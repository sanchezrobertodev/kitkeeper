use super::*;

fn opted_in() -> Settings {
    Settings {
        excluded_agents: vec![],
        ..Default::default()
    }
}

fn roots(home: &Path) -> AgentRoots {
    AgentRoots {
        home: home.into(),
        codex: home.join(".codex"),
        claude: home.join(".claude"),
        cli: [false; 3],
    }
}

fn skill(root: &Path, name: &str) -> PathBuf {
    let dir = root.join("skills").join(name);
    fs::create_dir_all(&dir).unwrap();
    fs::write(
        dir.join("SKILL.md"),
        format!("---\nname: {name}\ndescription: Example\n---\n"),
    )
    .unwrap();
    dir
}

#[test]
fn incomplete_metadata_keeps_the_skill_visible_for_cleanup() {
    let home = tempfile::tempdir().unwrap();
    let roots = roots(home.path());
    let folder = skill(&roots.codex, "problem");
    fs::write(folder.join("SKILL.md"), "no front matter").unwrap();
    skill(&roots.codex, "complete");
    let inv = scan(&roots, &opted_in(), &[]);
    assert_eq!(inv.installations.len(), 2);
    assert!(
        inv.installations
            .iter()
            .any(|s| s.name == "problem" && s.bindings[0].incomplete)
    );
    assert!(
        inv.installations
            .iter()
            .any(|s| s.name == "complete" && !s.bindings[0].incomplete)
    );
}

#[test]
fn claude_fallbacks_cannot_satisfy_codex_fields_on_a_shared_folder() {
    let home = tempfile::tempdir().unwrap();
    let roots = roots(home.path());
    let dir = skill(&roots.home.join(".agents"), "docs");
    let mut item = Item::new("docs".into(), Kind::Skill, crate::model::Source::Local, "docs".into());
    item.path = Some(display(&dir));
    item.description = Some("Body fallback".into());
    for text in [
        "Body fallback",
        "---\nname: docs\n---\nBody fallback",
        "---\ndescription: Documentation\n---\n",
        "---\nname: docs\ndescription: '  '\n---\n",
        "---\nname: docs\ndescription: invalid: yaml\n---\n",
        "---\nname: docs\ndescription: docs\n",
    ] {
        fs::write(dir.join("SKILL.md"), text).unwrap();
        let inv = scan(&roots, &opted_in(), std::slice::from_ref(&item));
        assert_eq!(inv.installations.len(), 1);
        let bindings = &inv.installations[0].bindings;
        assert!(bindings.iter().any(|b| b.agent == Agent::Claude && !b.incomplete));
        assert!(bindings.iter().any(|b| b.agent == Agent::Codex && b.incomplete));
    }
}

#[test]
fn bindings_keep_claude_ids_and_distinguish_copies() {
    let home = tempfile::tempdir().unwrap();
    let roots = roots(home.path());
    let a = skill(&roots.home.join(".agents"), "same");
    skill(&roots.home.join(".cursor"), "same");
    let mut item = Item::new(
        "user:original".into(),
        Kind::Skill,
        crate::model::Source::SkillsCli,
        "same".into(),
    );
    item.path = Some(display(&a));
    let inventory = scan(&roots, &opted_in(), &[item]);
    assert_eq!(inventory.installations.len(), 2);
    let shared = inventory.installations.iter().find(|i| i.bindings.len() == 3).unwrap();
    assert_eq!(shared.bindings[0].item_id.as_deref(), Some("user:original"));
    assert!(shared.bindings[1..].iter().all(|b| b.item_id.is_none()));
}

#[test]
fn codex_scopes_and_config_do_not_affect_cursor() {
    let home = tempfile::tempdir().unwrap();
    let roots = roots(home.path());
    let repo = home.path().join("repo");
    let cwd = repo.join("apps/web");
    fs::create_dir_all(repo.join(".git")).unwrap();
    fs::create_dir_all(&roots.codex).unwrap();
    let root = skill(&repo.join(".agents"), "base");
    skill(&cwd.join(".agents"), "inner");
    skill(&repo.join("other/.agents"), "sibling");
    skill(&cwd.join("nested/.cursor"), "cursor-only");
    let settings = Settings {
        projects: vec![display(&cwd), display(&repo.join("other"))],
        ..opted_in()
    };
    let file = roots.codex.join("config.toml");
    fs::write(
        &file,
        format!(
            "[[skills.config]]\nname='base'\nenabled=true\n[[skills.config]]\npath='{}'\nenabled=false\n",
            root.join("SKILL.md").display()
        ),
    )
    .unwrap();
    let inv = scan(&roots, &settings, &[]);
    assert_eq!(inv.installations.len(), 4);
    let base = inv.installations.iter().find(|i| i.name == "base").unwrap();
    assert_eq!(base.bindings.len(), 2);
    assert_eq!(base.bindings[0].observation.result, "disabled");
    assert_eq!(base.bindings[1].observation.result, "found");
    assert_eq!(base.bindings[0].project, Some(display(&repo)));
    let inner = inv.installations.iter().find(|i| i.name == "inner").unwrap();
    assert_eq!(inner.bindings[0].project, Some(display(&cwd)));
    fs::write(&file, "[broken").unwrap();
    let inv = scan(&roots, &settings, &[]);
    assert_eq!(inv.diagnostics[0].issue, "config");
    assert_eq!(inv.installations.len(), 4);
    assert!(
        inv.installations
            .iter()
            .flat_map(|i| &i.bindings)
            .filter(|b| b.agent == Agent::Codex)
            .all(|b| b.observation.result == "unknown")
    );
}

#[test]
fn opt_out_leaves_agent_files_untouched() {
    let home = tempfile::tempdir().unwrap();
    let roots = roots(home.path());
    let folder = skill(&roots.codex, "example");
    let prefs = Settings {
        excluded_agents: vec![Agent::Codex],
        ..Default::default()
    };
    let inv = scan(&roots, &prefs, &[]);
    assert_eq!(inv.detected, [Agent::Codex]);
    assert!(inv.installations.is_empty());
    assert!(folder.join("SKILL.md").is_file());
    assert!(!roots.claude.exists());
}

#[test]
fn fresh_offline_home_scans_no_additional_agents_until_selected() {
    let home = tempfile::tempdir().unwrap();
    let roots = roots(home.path());
    assert!(scan(&roots, &Settings::default(), &[]).installations.is_empty());
    let path = skill(&roots.codex, "offline");
    assert!(scan(&roots, &Settings::default(), &[]).installations.is_empty());
    assert_eq!(scan(&roots, &opted_in(), &[]).installations.len(), 1);
    assert!(scan(&roots, &Settings::default(), &[]).installations.is_empty());
    assert!(path.join("SKILL.md").is_file());
}

#[cfg(unix)]
#[test]
fn links_resolve_by_folder_and_broken_links_report_diagnostics() {
    let home = tempfile::tempdir().unwrap();
    let roots = roots(home.path());
    let real = skill(&roots.codex, "original");
    let cursor = roots.home.join(".cursor/skills");
    fs::create_dir_all(&cursor).unwrap();
    std::os::unix::fs::symlink(real, cursor.join("link")).unwrap();
    std::os::unix::fs::symlink(home.path().join("missing"), cursor.join("broken")).unwrap();
    let inv = scan(&roots, &opted_in(), &[]);
    assert_eq!(inv.installations.len(), 1);
    assert!(inv.installations[0].bindings.iter().any(|b| b.path.ends_with("link")));
    assert_eq!(inv.diagnostics[0].issue, "unresolved");
}

#[test]
#[ignore = "local synthetic scan timing, run with --ignored --nocapture"]
fn inventory_timing() {
    let home = tempfile::tempdir().unwrap();
    let roots = roots(home.path());
    for n in 0..100 {
        skill(&roots.claude, &format!("skill-{n}"));
        skill(&roots.home.join(".agents"), &format!("skill-{n}"));
    }
    fs::create_dir_all(roots.home.join(".cursor")).unwrap();
    for with_agents in [false, true] {
        let mut times = Vec::new();
        for _ in 0..11 {
            let start = std::time::Instant::now();
            let raw = crate::scan::skills::user_skills(&roots.claude.join("skills"), &Default::default());
            assert_eq!(raw.len(), 100);
            if with_agents {
                let inv = scan(&roots, &opted_in(), &raw);
                assert_eq!(inv.installations.len(), 200);
            }
            times.push(start.elapsed().as_millis());
        }
        times.sort();
        println!("multi-agent {with_agents}, median {} ms", times[5]);
    }
}
