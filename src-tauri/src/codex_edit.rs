//! One append-only override, backed up locally. Undo is available until another edit changes the file.
use crate::operations::hash;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

#[derive(Serialize, Deserialize)]
struct Receipt {
    skill: PathBuf,
    config: PathBuf,
    existed: bool,
    before: String,
    after: String,
}
fn read(path: &Path) -> Result<Option<Vec<u8>>, String> {
    if path.is_symlink() {
        return Err("Linked configuration is read-only".into());
    }
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn replace(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("Missing parent")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    tmp.write_all(bytes)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn revision(config: &Path) -> Result<String, String> {
    Ok(read(config)?.as_deref().map(hash).unwrap_or_default())
}

pub fn can_undo(data: &Path, config: &Path, skill: &Path) -> bool {
    let Some(r) = receipt(data) else { return false };
    r.skill == skill && r.config == config && revision(config).is_ok_and(|s| s == r.after)
}
pub fn undo_target(data: &Path, config: &Path) -> Option<String> {
    let r = receipt(data)?;
    if !can_undo(data, config, &r.skill) {
        return None;
    }
    Some(r.skill.parent()?.display().to_string())
}
fn receipt(data: &Path) -> Option<Receipt> {
    serde_json::from_slice(&fs::read(data.join("codex-receipt.json")).ok()?).ok()
}

pub fn apply(
    data: &Path,
    config: &Path,
    skill: &Path,
    enabled: bool,
    undo: bool,
    expected: &str,
) -> Result<(), String> {
    let current = read(config)?;
    let stale = "Codex settings changed. Review again.";
    if current.as_deref().map(hash).unwrap_or_default() != expected {
        return Err(stale.into());
    }
    let backup = data.join("codex-before.toml");
    let record = data.join("codex-receipt.json");
    if undo {
        let r = receipt(data).ok_or(stale)?;
        let previous = read(&backup)?.ok_or(stale)?;
        if r.config != config
            || r.skill != skill
            || r.after != expected
            || r.before != hash(&previous)
            || revision(config)? != expected
        {
            return Err(stale.into());
        }
        if r.existed {
            replace(config, &previous)?;
        } else {
            fs::remove_file(config).map_err(|e| e.to_string())?;
        }
        let _ = fs::remove_file(record);
        let _ = fs::remove_file(backup);
        return Ok(());
    }
    let old = current.as_deref().unwrap_or_default();
    let path = skill.to_str().ok_or("Non-UTF8 skill path")?;
    let quoted = serde_json::to_string(path).map_err(|e| e.to_string())?;
    let next = format!(
        "{}\n[[skills.config]]\npath = {quoted}\nenabled = {enabled}\n",
        std::str::from_utf8(old).map_err(|e| e.to_string())?
    );
    toml::from_str::<toml::Table>(&next).map_err(|_| "Cannot safely append a Codex skill override")?;
    let r = Receipt {
        skill: skill.into(),
        config: config.into(),
        existed: current.is_some(),
        before: hash(old),
        after: hash(next.as_bytes()),
    };
    replace(&backup, old)?;
    replace(&record, &serde_json::to_vec(&r).map_err(|e| e.to_string())?)?;
    if revision(config)? != expected {
        return Err(stale.into());
    }
    replace(config, next.as_bytes())
}

#[test]
fn override_preserves_settings_and_rejects_external_edits() {
    let d = tempfile::tempdir().unwrap();
    let file = d.path().join("config.toml");
    let skill = d.path().join("example/SKILL.md");
    let initial = b"# unrelated\nmodel = 'demo'\n";
    fs::write(&file, initial).unwrap();
    apply(d.path(), &file, &skill, false, false, &hash(initial)).unwrap();
    let after = revision(&file).unwrap();
    assert!(can_undo(d.path(), &file, &skill));
    apply(d.path(), &file, &skill, true, true, &after).unwrap();
    assert_eq!(fs::read(&file).unwrap(), initial);
    apply(d.path(), &file, &skill, false, false, &hash(initial)).unwrap();
    fs::write(&file, "# external").unwrap();
    assert!(apply(d.path(), &file, &skill, true, true, &after).is_err());
    assert_eq!(fs::read_to_string(&file).unwrap(), "# external");
}
