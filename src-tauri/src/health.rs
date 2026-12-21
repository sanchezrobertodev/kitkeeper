//! Skill problems found offline after a scan: front matter, description, and names that clash.
//! Missing or replaced `skills` CLI links are found by the scanner, which knows the lockfile.

use std::path::Path;

use crate::model::{Issue, Item, Kind};
use crate::scan::front_matter_block;

/// Default combined listing budget for a single Claude Code skill.
const DEFAULT_LISTING_LIMIT: usize = 1536;

pub fn issue(code: &str, message: impl Into<String>) -> Issue {
    Issue {
        code: code.into(),
        message: message.into(),
        params: Default::default(),
    }
}

pub fn check(items: &mut [Item]) {
    if items.is_empty() {
        return;
    }
    let limit = crate::scan::read_json(&crate::paths::user_settings_file())
        .and_then(|v| v["skillListingMaxDescChars"].as_u64())
        .and_then(|n| usize::try_from(n).ok())
        .unwrap_or(DEFAULT_LISTING_LIMIT);
    for item in items.iter_mut().filter(|i| i.kind == Kind::Skill) {
        if let Some(text) = item
            .path
            .as_ref()
            .and_then(|p| std::fs::read_to_string(Path::new(p).join("SKILL.md")).ok())
        {
            check_listing(item, &text, limit);
        }
    }

    // An overlapping name is a review hint. Nested and qualified commands can coexist.
    let skills: Vec<(usize, String, Option<String>, String)> = items
        .iter()
        .enumerate()
        .filter(|(_, i)| i.kind == Kind::Skill)
        .map(|(n, i)| {
            (
                n,
                i.name.clone(),
                i.meta.get("Project").cloned(),
                i.path.clone().unwrap_or_default(),
            )
        })
        .collect();
    for (n, name, project, _) in &skills {
        let clashes: Vec<&str> = skills
            .iter()
            .filter(|(m, other, other_project, _)| {
                m != n && other == name && (project.is_none() || other_project.is_none() || other_project == project)
            })
            .map(|(.., path)| path.as_str())
            .collect();
        if !clashes.is_empty() {
            items[*n].issues.push(
                issue(
                    "duplicate-name",
                    format!(
                        "Another skill uses the name `{name}` ({}). Compare scope and contents before removing a copy.",
                        clashes.join(", ")
                    ),
                )
                .with("name", name)
                .with("paths", clashes.join(", ")),
            );
        }
    }
}

fn check_listing(item: &mut Item, text: &str, limit: usize) {
    let body = crate::scan::without_front_matter(text);
    let fields = front_matter_block(text).map(|block| {
        if body == text.trim_start_matches('\u{feff}') {
            return None;
        }
        if block.trim().is_empty() {
            return Some(serde_yaml::Mapping::new());
        }
        serde_yaml::from_str::<serde_yaml::Mapping>(&block).ok()
    });
    if matches!(fields, Some(None)) {
        item.issues.push(issue(
            "bad-frontmatter",
            "Check the YAML front matter. Claude Code may ignore its fields.",
        ));
    }
    let fields = fields.flatten();
    let field = |key: &str| {
        fields
            .as_ref()
            .and_then(|m| m.get(key)?.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
    };
    let description = field("description").or_else(|| body.lines().map(str::trim).find(|s| !s.is_empty()));
    item.description = description.map(str::to_owned);
    let count: usize = [description, field("when_to_use")]
        .into_iter()
        .flatten()
        .map(|s| s.chars().count())
        .sum();
    if count > limit {
        item.issues.push(
            issue(
                "long-description",
                format!("The listing text has {count} characters. Claude Code may shorten it to {limit}."),
            )
            .with("count", count)
            .with("limit", limit),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Source;

    fn codes(v: &[Issue]) -> Vec<&str> {
        v.iter().map(|i| i.code.as_str()).collect()
    }

    #[test]
    fn claude_accepts_optional_fields_and_falls_back_to_the_body() {
        let mut item = Item::new("a".into(), Kind::Skill, Source::Local, "a".into());
        for text in [
            "\n# Title\nDetails",
            "---\nname: a\n---\n\n# Title\nDetails",
            "---\n---\n# Title",
        ] {
            check_listing(&mut item, text, DEFAULT_LISTING_LIMIT);
            assert_eq!(item.description.as_deref(), Some("# Title"));
            assert!(item.issues.is_empty());
        }
        check_listing(
            &mut item,
            "---\ndescription: Use when: x\n---\n# Title",
            DEFAULT_LISTING_LIMIT,
        );
        assert_eq!(codes(&item.issues), ["bad-frontmatter"]);
        assert_eq!(item.description.as_deref(), Some("# Title"));
    }

    #[test]
    fn listing_budget_combines_both_fields_and_counts_characters() {
        let mut item = Item::new("a".into(), Kind::Skill, Source::Local, "a".into());
        let text = format!("---\ndescription: {}\nwhen_to_use: 試験\n---\n", "x".repeat(1534));
        check_listing(&mut item, &text, DEFAULT_LISTING_LIMIT);
        assert!(item.issues.is_empty());
        check_listing(&mut item, &text, 1535);
        assert_eq!(codes(&item.issues), ["long-description"]);
        assert_eq!(item.issues[0].params["count"], "1536");
        assert_eq!(item.issues[0].params["limit"], "1535");
    }

    #[test]
    fn duplicate_names_only_clash_within_a_session() {
        let skill = |id: &str, name: &str, project: Option<&str>| {
            let mut i = Item::new(id.into(), Kind::Skill, Source::Local, name.into());
            i.description = Some("d".into());
            i.path = Some(format!("/skills/{id}"));
            if let Some(p) = project {
                i.meta.insert("Project".into(), p.into());
            }
            i
        };
        let mut items = vec![
            skill("a", "same", None),
            skill("b", "same", Some("/p1")),
            skill("c", "proj", Some("/p1")),
            skill("d", "proj", Some("/p2")),
        ];
        check(&mut items);
        let dup = |i: &Item| i.issues.iter().any(|x| x.code == "duplicate-name");
        assert!(dup(&items[0]) && dup(&items[1]));
        assert!(
            !dup(&items[2]) && !dup(&items[3]),
            "different projects never load together"
        );
        assert!(items[0].issues.iter().any(|x| x.message.contains("/skills/b")));
    }
}
