//! Compare all skill files on demand. An incomplete comparison never suggests removal.
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

fn files(root: &Path) -> Option<BTreeMap<PathBuf, u64>> {
    let mut files = BTreeMap::new();
    let mut dirs = vec![root.to_owned()];
    while let Some(dir) = dirs.pop() {
        for entry in fs::read_dir(dir).ok()? {
            let path = entry.ok()?.path();
            let meta = path.symlink_metadata().ok()?;
            #[cfg(windows)]
            if std::os::windows::fs::MetadataExt::file_attributes(&meta) & 0x400 != 0 {
                return None; // Junction or other reparse point
            }
            if meta.is_dir() {
                dirs.push(path);
            } else if meta.is_file() {
                files.insert(path.strip_prefix(root).ok()?.to_owned(), meta.len());
            } else {
                return None;
            }
        }
    }
    files.contains_key(Path::new("SKILL.md")).then_some(files)
}

pub fn identical(a: &Path, b: &Path) -> Option<bool> {
    let (a, b) = (a.canonicalize().ok()?, b.canonicalize().ok()?);
    if a.starts_with(&b) || b.starts_with(&a) {
        return None;
    }
    let left = files(&a)?;
    if left != files(&b)? {
        return Some(false);
    }
    let (mut x, mut y) = ([0; 16384], [0; 16384]);
    for (path, mut remaining) in left {
        let mut f = File::open(a.join(&path)).ok()?;
        let mut g = File::open(b.join(&path)).ok()?;
        while remaining > 0 {
            let n = remaining.min(x.len() as u64) as usize;
            f.read_exact(&mut x[..n]).ok()?;
            g.read_exact(&mut y[..n]).ok()?;
            if x[..n] != y[..n] {
                return Some(false);
            }
            remaining -= n as u64;
        }
        if f.read(&mut x).ok()? != 0 || g.read(&mut y).ok()? != 0 {
            return None;
        }
    }
    Some(true)
}

#[test]
fn compare_includes_scripts_and_references() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    assert_eq!(identical(a.path(), b.path()), None);
    for dir in [a.path(), b.path()] {
        fs::write(dir.join("SKILL.md"), "same").unwrap();
        fs::create_dir(dir.join("scripts")).unwrap();
        fs::write(dir.join("scripts/example.js"), "first").unwrap();
    }
    assert_eq!(identical(a.path(), b.path()), Some(true));
    fs::write(b.path().join("scripts/example.js"), "other").unwrap();
    assert_eq!(identical(a.path(), b.path()), Some(false));
    assert_eq!(identical(a.path(), a.path()), None);
}
