//! Data profiles. Debug builds can switch to an empty "sandbox" profile to test a
//! fresh install, and switch back, without touching the real courses or progress.

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

pub const SANDBOX_DIR: &str = "dev-sandbox";
/// Resolved by tauri-plugin-sql against the app config directory.
pub const SANDBOX_DATABASE_URL: &str = "sqlite:dev-sandbox/atelier.db";
const PROFILE_FILENAME: &str = "dev-profile.json";
const DATABASE_FILENAME: &str = "atelier.db";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Profile {
    #[default]
    Real,
    Sandbox,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct ProfileFile {
    active: Profile,
}

pub fn read_json_or_default<T: DeserializeOwned + Default>(path: &Path) -> T {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

/// Writes through a temporary file so a crash never leaves a half-written file.
pub fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let describe = |e: &dyn std::fmt::Display| format!("Failed to save {}: {e}", path.display());
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| describe(&e))?;
    }
    let body = serde_json::to_string_pretty(value).map_err(|e| describe(&e))?;
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, format!("{body}\n")).map_err(|e| describe(&e))?;
    fs::rename(&temp, path).map_err(|e| describe(&e))
}

/// Release builds always use the real profile, whatever the file says.
pub fn active_profile(real_root: &Path, debug_build: bool) -> Profile {
    if !debug_build {
        return Profile::Real;
    }
    read_json_or_default::<ProfileFile>(&real_root.join(PROFILE_FILENAME)).active
}

pub fn save_active_profile(real_root: &Path, profile: Profile) -> Result<(), String> {
    write_json(
        &real_root.join(PROFILE_FILENAME),
        &ProfileFile { active: profile },
    )
}

pub fn profile_root(real_root: &Path, profile: Profile) -> PathBuf {
    match profile {
        Profile::Real => real_root.to_path_buf(),
        Profile::Sandbox => real_root.join(SANDBOX_DIR),
    }
}

/// Empties `<root>/dev-sandbox` and nothing else. The database file stays because
/// tauri-plugin-sql runs migrations once per process, so a recreated file would have
/// no tables. The frontend clears its rows instead.
pub fn reset_sandbox(root: &Path) -> Result<(), String> {
    let sandbox = root.join(SANDBOX_DIR);
    match fs::symlink_metadata(&sandbox) {
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(format!("Failed to inspect the sandbox: {e}")),
        Ok(meta) if !meta.is_dir() => {
            return Err("The sandbox path is not a plain directory, so it was not cleared.".into())
        }
        Ok(_) => {
            let entries =
                fs::read_dir(&sandbox).map_err(|e| format!("Failed to read the sandbox: {e}"))?;
            for entry in entries {
                let entry = entry.map_err(|e| format!("Failed to read the sandbox: {e}"))?;
                if entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(DATABASE_FILENAME)
                {
                    continue;
                }
                let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
                let removed = if is_dir {
                    fs::remove_dir_all(entry.path())
                } else {
                    fs::remove_file(entry.path())
                };
                removed.map_err(|e| format!("Failed to clear the sandbox: {e}"))?;
            }
        }
    }
    fs::create_dir_all(&sandbox).map_err(|e| format!("Failed to create the sandbox: {e}"))
}

#[cfg(test)]
pub(crate) mod test_support {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_ID: AtomicU64 = AtomicU64::new(0);

    pub struct TempDir(pub PathBuf);

    impl TempDir {
        pub fn new() -> Self {
            let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir()
                .join(format!("atelier-profile-{}-{id}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::TempDir;
    use super::*;

    #[test]
    fn release_builds_ignore_a_saved_sandbox_profile() {
        let temp = TempDir::new();
        save_active_profile(&temp.0, Profile::Sandbox).unwrap();
        assert_eq!(active_profile(&temp.0, true), Profile::Sandbox);
        assert_eq!(active_profile(&temp.0, false), Profile::Real);
    }

    #[test]
    fn reset_clears_only_the_sandbox_and_keeps_its_database() {
        let temp = TempDir::new();
        let sandbox = temp.0.join(SANDBOX_DIR);
        fs::create_dir_all(temp.0.join("courses/kafka")).unwrap();
        fs::write(temp.0.join("provider-config.json"), "{}").unwrap();
        fs::create_dir_all(sandbox.join("courses/draft")).unwrap();
        fs::write(sandbox.join("mcp.json"), "{}").unwrap();
        fs::write(sandbox.join("atelier.db"), "db").unwrap();

        reset_sandbox(&temp.0).unwrap();

        assert!(temp.0.join("courses/kafka").is_dir());
        assert!(temp.0.join("provider-config.json").is_file());
        assert!(!sandbox.join("courses").exists());
        assert!(!sandbox.join("mcp.json").exists());
        assert!(sandbox.join("atelier.db").is_file());
    }

    #[cfg(unix)]
    #[test]
    fn reset_refuses_a_symlinked_sandbox_and_does_not_follow_links_inside() {
        let temp = TempDir::new();
        let outside = temp.0.join("real-courses");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("keep.txt"), "keep").unwrap();

        let sandbox = temp.0.join(SANDBOX_DIR);
        std::os::unix::fs::symlink(&outside, &sandbox).unwrap();
        assert!(reset_sandbox(&temp.0).is_err());
        assert!(outside.join("keep.txt").is_file());

        fs::remove_file(&sandbox).unwrap();
        fs::create_dir_all(&sandbox).unwrap();
        std::os::unix::fs::symlink(&outside, sandbox.join("courses")).unwrap();
        reset_sandbox(&temp.0).unwrap();
        assert!(!sandbox.join("courses").exists());
        assert!(outside.join("keep.txt").is_file());
    }
}
