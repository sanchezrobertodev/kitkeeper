//! Public GitHub skills with just a SKILL.md. Preview freezes the bytes. No clone or script execution.
use crate::{operations::hash, scan::front_matter};
use serde::{Deserialize, Serialize};
use std::{io::Write, path::Path};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Candidate {
    pub id: String,
    pub name: String,
    pub source: String,
    pub revision: String,
    pub content: String,
}

#[derive(Deserialize)]
struct Entry {
    name: String,
    path: String,
    #[serde(rename = "type")]
    kind: String,
}

fn simple(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && !s.starts_with(['.', '-'])
        && !s.ends_with('.')
        && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}
fn repository(url: &str) -> Result<String, String> {
    let name = url
        .trim()
        .trim_end_matches('/')
        .strip_prefix("https://github.com/")
        .ok_or("Expected a public https://github.com/owner/repository URL")?
        .trim_end_matches(".git");
    if name.split('/').count() != 2 || !name.split('/').all(simple) {
        return Err("Invalid GitHub repository".into());
    }
    Ok(name.into())
}
async fn get(client: &reqwest::Client, url: String) -> Result<String, String> {
    let mut response = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if data.len() + chunk.len() > 1_048_576 {
            return Err("Repository listing is too large".into());
        }
        data.extend_from_slice(&chunk);
    }
    String::from_utf8(data).map_err(|e| e.to_string())
}

pub async fn list(url: &str) -> Result<Vec<Candidate>, String> {
    let repo = repository(url)?;
    let client = crate::updates::http();
    let base = format!("https://api.github.com/repos/{repo}");
    let info: serde_json::Value =
        serde_json::from_str(&get(&client, format!("{base}/commits/HEAD")).await?).map_err(|e| e.to_string())?;
    let sha = info["sha"]
        .as_str()
        .filter(|s| s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or("Unknown revision")?;
    let mut paths = vec![String::new()];
    let mut out = vec![];
    while let Some(path) = paths.pop() {
        let items: Vec<Entry> = serde_json::from_str(&get(&client, format!("{base}/contents/{path}?ref={sha}")).await?)
            .map_err(|e| e.to_string())?;
        if items.len() == 1 && items[0].kind == "file" && items[0].name == "SKILL.md" {
            let file = &items[0].path;
            if !file.split('/').all(simple) {
                continue;
            }
            let content = get(
                &client,
                format!("https://raw.githubusercontent.com/{repo}/{sha}/{file}"),
            )
            .await?;
            let meta = front_matter(&content);
            if let Some(name) = meta.name.filter(|n| simple(n) && n.len() <= 64)
                && meta.description.is_some()
                && content.len() <= 65536
            {
                out.push(Candidate {
                    id: format!("standalone:{}", hash(format!("{repo}/{sha}/{file}").as_bytes())),
                    name,
                    source: format!("{repo}/{file}"),
                    revision: sha.to_string(),
                    content,
                });
            }
        } else if path.is_empty() || path == "skills" {
            paths.extend(
                items
                    .into_iter()
                    .filter(|e| {
                        e.kind == "dir"
                            && simple(&e.name)
                            && e.path.split('/').all(simple)
                            && (path == "skills" || e.name == "skills")
                    })
                    .take(16)
                    .map(|e| e.path),
            );
        }
    }
    Ok(out)
}

pub fn install(destination: &Path, content: &str) -> Result<(), String> {
    let parent = destination.parent().ok_or("No destination folder")?;
    if parent.is_symlink() || parent.parent().is_some_and(Path::is_symlink) {
        return Err("Cannot install through a linked skill directory".into());
    }
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    std::fs::create_dir(destination).map_err(|e| e.to_string())?;
    let path = destination.join("SKILL.md");
    let mut file = std::fs::File::create_new(path).map_err(|e| e.to_string())?;
    file.write_all(content.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())
}

#[test]
fn only_public_repositories_and_new_destinations() {
    assert_eq!(repository("https://github.com/org/docs.git").unwrap(), "org/docs");
    for url in [
        "https://example.com/a/b",
        "https://github.com/a/..",
        "https://github.com/a/b/c",
        "file:///tmp",
    ] {
        assert!(repository(url).is_err());
    }
    let temp = tempfile::tempdir().unwrap();
    let dest = temp.path().join("skill");
    install(&dest, "first").unwrap();
    assert!(install(&dest, "other").is_err());
    assert_eq!(std::fs::read_to_string(dest.join("SKILL.md")).unwrap(), "first");
}
