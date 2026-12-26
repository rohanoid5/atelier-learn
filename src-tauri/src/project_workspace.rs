use crate::compiler::now_timestamp;
use crate::manifest_schema::MilestoneProject;
use crate::vault::{find_binary_on_path, without_verbatim_prefix};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

pub const MAX_TEST_OUTPUT_BYTES: usize = 64 * 1024;
pub const MAX_DIFF_BYTES: usize = 24 * 1024;
pub const DEFAULT_TEST_TIMEOUT_SECS: u64 = 60;
pub const MAX_TEST_TIMEOUT_SECS: u64 = 120;

const IGNORED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum AllowlistedTestRunner {
    #[serde(rename = "pytest")]
    Pytest,
    #[serde(rename = "vitest")]
    Vitest,
    #[serde(rename = "cargo-test")]
    CargoTest,
    #[serde(rename = "go-test")]
    GoTest,
    #[serde(rename = "npm-test")]
    NpmTest,
}

impl AllowlistedTestRunner {
    pub fn as_id(self) -> &'static str {
        match self {
            Self::Pytest => "pytest",
            Self::Vitest => "vitest",
            Self::CargoTest => "cargo-test",
            Self::GoTest => "go-test",
            Self::NpmTest => "npm-test",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::Pytest => "pytest",
            Self::Vitest => "vitest",
            Self::CargoTest => "cargo test",
            Self::GoTest => "go test",
            Self::NpmTest => "npm test",
        }
    }
}

/// Strictly parses a runner identifier against the closed allowlist.
/// Rejects arbitrary binaries, shell operators, or command chains.
pub fn parse_allowlisted_runner(raw: &str) -> Result<AllowlistedTestRunner, String> {
    let trimmed = raw.trim();
    match trimmed {
        "pytest" => Ok(AllowlistedTestRunner::Pytest),
        "vitest" => Ok(AllowlistedTestRunner::Vitest),
        "cargo-test" => Ok(AllowlistedTestRunner::CargoTest),
        "go-test" => Ok(AllowlistedTestRunner::GoTest),
        "npm-test" => Ok(AllowlistedTestRunner::NpmTest),
        _ => Err(format!(
            "Command \"{trimmed}\" is not in the allowlist. Allowed runners: pytest, vitest, cargo-test, go-test, npm-test."
        )),
    }
}

/// Validates an optional test filter pattern to prevent shell/argument injection.
pub fn sanitize_test_filter(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(value) = raw else {
        return Ok(None);
    };
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > 80 {
        return Err("Test filter must be 80 characters or fewer.".to_string());
    }
    if trimmed.starts_with('-') {
        return Err("Test filter cannot start with '-' (flag injection rejected).".to_string());
    }
    if trimmed.contains("..") {
        return Err("Test filter cannot contain '..'.".to_string());
    }
    let valid = trimmed.bytes().all(|b| {
        b.is_ascii_alphanumeric()
            || matches!(b, b'_' | b'.' | b':' | b'/' | b'-' | b' ')
    });
    if !valid {
        return Err(
            "Test filter contains disallowed characters. Use letters, digits, spaces, or _ . : / - only."
                .to_string(),
        );
    }
    Ok(Some(trimmed.to_string()))
}

fn is_forbidden_system_root(canonical: &Path) -> bool {
    if canonical.parent().is_none() {
        return true;
    }
    let normalized = canonical.to_string_lossy();
    let lower = normalized.to_ascii_lowercase();
    const FORBIDDEN_UNIX: &[&str] = &[
        "/",
        "/etc",
        "/usr",
        "/bin",
        "/sbin",
        "/system",
        "/library",
        "/var",
        "/proc",
        "/sys",
        "/dev",
        "/private/etc",
    ];
    if FORBIDDEN_UNIX.iter().any(|root| lower == *root) {
        return true;
    }
    if lower == "c:\\" || lower == "c:\\windows" || lower == "c:\\program files" {
        return true;
    }
    false
}

fn reject_raw_path_hazards(raw_path: &str) -> Result<PathBuf, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Workspace path cannot be empty.".to_string());
    }
    if trimmed.contains('\0') || trimmed.contains('\n') || trimmed.contains('\r') {
        return Err("Workspace path contains invalid control characters.".to_string());
    }
    let path = PathBuf::from(trimmed);
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err("Workspace path cannot contain '..' traversal segments.".to_string());
        }
    }
    Ok(path)
}

/// Validates and canonicalizes an existing local workspace directory.
pub fn validate_workspace_root(raw_path: &str) -> Result<PathBuf, String> {
    let candidate = reject_raw_path_hazards(raw_path)?;
    if !candidate.exists() {
        return Err(format!(
            "Workspace directory does not exist: {}",
            candidate.display()
        ));
    }
    let canonical = fs::canonicalize(&candidate)
        .map_err(|e| format!("Failed to canonicalize workspace directory: {e}"))?;
    if !canonical.is_dir() {
        return Err("Workspace path must point to a directory, not a file.".to_string());
    }
    if is_forbidden_system_root(&canonical) {
        return Err("Refusing to bind a system root directory as a project workspace.".to_string());
    }
    Ok(canonical)
}

/// Validates an existing directory or creates a single safe child directory under an existing parent.
pub fn validate_scaffold_target_dir(raw_path: &str) -> Result<PathBuf, String> {
    let candidate = reject_raw_path_hazards(raw_path)?;
    if candidate.exists() {
        return validate_workspace_root(raw_path);
    }
    let parent = candidate
        .parent()
        .ok_or_else(|| "Scaffold target must have a valid parent directory.".to_string())?;
    let child_name = candidate
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty() && *s != "." && *s != "..")
        .ok_or_else(|| "Invalid scaffold folder name.".to_string())?;

    let canonical_parent = validate_workspace_root(&parent.to_string_lossy())?;
    let target = canonical_parent.join(child_name);
    fs::create_dir(&target)
        .map_err(|e| format!("Failed to create workspace directory: {e}"))?;
    validate_workspace_root(&target.to_string_lossy())
}

/// Resolves a relative file path strictly inside `canonical_root`, rejecting traversal and symlink escapes.
pub fn resolve_confined_child_file(
    canonical_root: &Path,
    relative_path: &str,
) -> Result<PathBuf, String> {
    if relative_path.is_empty()
        || relative_path.contains('\0')
        || relative_path.contains('\\')
        || relative_path.starts_with('/')
    {
        return Err(format!("Unsafe relative path: {relative_path}"));
    }
    let rel = Path::new(relative_path);
    for comp in rel.components() {
        match comp {
            Component::Normal(_) => {}
            _ => {
                return Err(format!(
                    "Relative path escapes confined workspace: {relative_path}"
                ));
            }
        }
    }

    let full = canonical_root.join(rel);
    if let Some(parent) = full.parent() {
        // Walk each intermediate directory component to block symlink escapes before creating dirs.
        let mut cursor = canonical_root.to_path_buf();
        if let Ok(rel_parent) = parent.strip_prefix(canonical_root) {
            for comp in rel_parent.components() {
                cursor.push(comp);
                if let Ok(meta) = fs::symlink_metadata(&cursor) {
                    if meta.file_type().is_symlink() {
                        return Err("Symlink directory inside workspace is not allowed for scaffolding.".to_string());
                    }
                    let resolved = fs::canonicalize(&cursor)
                        .map_err(|e| format!("Failed to resolve directory: {e}"))?;
                    if !resolved.starts_with(canonical_root) {
                        return Err("Target directory escapes confined workspace.".to_string());
                    }
                }
            }
        }
    }

    if let Ok(meta) = fs::symlink_metadata(&full) {
        if meta.file_type().is_symlink() {
            return Err("Refusing to write through a symlink inside the workspace.".to_string());
        }
        let resolved = fs::canonicalize(&full)
            .map_err(|e| format!("Failed to resolve target file: {e}"))?;
        if !resolved.starts_with(canonical_root) {
            return Err("Target file escapes confined workspace.".to_string());
        }
    }

    Ok(full)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInspection {
    pub canonical_path: String,
    pub exists: bool,
    pub is_git_repo: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_branch: Option<String>,
    pub detected_runners: Vec<AllowlistedTestRunner>,
    pub file_count: usize,
    pub top_entries: Vec<String>,
}

fn detect_runners_in_dir(root: &Path) -> Vec<AllowlistedTestRunner> {
    let mut found = Vec::new();
    let mut push_unique = |runner: AllowlistedTestRunner| {
        if !found.contains(&runner) {
            found.push(runner);
        }
    };

    let package_json = root.join("package.json");
    if package_json.is_file() {
        if let Ok(raw) = fs::read_to_string(&package_json) {
            if raw.contains("\"vitest\"") {
                push_unique(AllowlistedTestRunner::Vitest);
            }
            if raw.contains("\"test\"") {
                push_unique(AllowlistedTestRunner::NpmTest);
            }
        }
    }

    if root.join("vitest.config.ts").is_file()
        || root.join("vitest.config.js").is_file()
        || root.join("vitest.config.mts").is_file()
    {
        push_unique(AllowlistedTestRunner::Vitest);
    }

    if root.join("pytest.ini").is_file()
        || root.join("pyproject.toml").is_file()
        || root.join("requirements.txt").is_file()
        || root.join("setup.py").is_file()
    {
        push_unique(AllowlistedTestRunner::Pytest);
    } else if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            if entry
                .path()
                .extension()
                .and_then(|s| s.to_str())
                == Some("py")
            {
                push_unique(AllowlistedTestRunner::Pytest);
                break;
            }
        }
    }

    if root.join("Cargo.toml").is_file() {
        push_unique(AllowlistedTestRunner::CargoTest);
    }

    if root.join("go.mod").is_file() {
        push_unique(AllowlistedTestRunner::GoTest);
    }

    found
}

fn count_workspace_files(dir: &Path, root: &Path, depth: usize, count: &mut usize) {
    if depth > 4 || *count >= 500 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if IGNORED_DIRS.contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let Ok(canonical) = fs::canonicalize(&path) else {
            continue;
        };
        if !canonical.starts_with(root) {
            continue;
        }
        if meta.is_file() {
            *count += 1;
        } else if meta.is_dir() {
            count_workspace_files(&canonical, root, depth + 1, count);
        }
    }
}

fn probe_git_info(canonical_root: &Path) -> (bool, Option<String>) {
    let check = std::process::Command::new("git")
        .arg("-C")
        .arg(canonical_root)
        .args(["rev-parse", "--is-inside-work-tree"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output();

    let is_git = match check {
        Ok(out) if out.status.success() => {
            String::from_utf8_lossy(&out.stdout).trim() == "true"
        }
        _ => false,
    };

    if !is_git {
        return (false, None);
    }

    let branch = std::process::Command::new("git")
        .arg("-C")
        .arg(canonical_root)
        .args(["rev-parse", "--abbrev-ref", "HEAD"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    (true, branch)
}

pub fn inspect_project_workspace(raw_path: &str) -> Result<WorkspaceInspection, String> {
    let canonical = validate_workspace_root(raw_path)?;
    let (is_git_repo, git_branch) = probe_git_info(&canonical);
    let detected_runners = detect_runners_in_dir(&canonical);
    let mut file_count = 0usize;
    count_workspace_files(&canonical, &canonical, 0, &mut file_count);

    let mut top_entries = Vec::new();
    if let Ok(entries) = fs::read_dir(&canonical) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name == ".git" || name == "node_modules" || name == "target" {
                continue;
            }
            top_entries.push(name);
        }
    }
    top_entries.sort();
    top_entries.truncate(16);

    Ok(WorkspaceInspection {
        canonical_path: canonical.to_string_lossy().into_owned(),
        exists: true,
        is_git_repo,
        git_branch,
        detected_runners,
        file_count,
        top_entries,
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaffoldWorkspaceRequest {
    pub local_path: String,
    pub project: MilestoneProject,
    pub template: AllowlistedTestRunner,
    #[serde(default)]
    pub overwrite: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaffoldWorkspaceResult {
    pub workspace_path: String,
    pub created_files: Vec<String>,
    pub skipped_files: Vec<String>,
}

fn render_project_readme(project: &MilestoneProject, template: AllowlistedTestRunner) -> String {
    let mut out = format!(
        "# {}\n\n{}\n\n- **Estimated effort:** {} minutes\n- **Test runner:** `{}`\n\n## Milestones\n\n",
        project.title,
        project.brief,
        project.estimated_minutes,
        template.display_name()
    );
    for (idx, m) in project.milestones.iter().enumerate() {
        out.push_str(&format!("### {}. {} (`{}`)\n\n{}\n\n", idx + 1, m.title, m.id, m.brief));
        if !m.acceptance_checks.is_empty() {
            out.push_str("**Done when:**\n");
            for check in &m.acceptance_checks {
                out.push_str(&format!("- [ ] {check}\n"));
            }
            out.push('\n');
        }
        if !m.rubric.is_empty() {
            out.push_str("**Reviewed for:**\n");
            for point in &m.rubric {
                out.push_str(&format!("- {point}\n"));
            }
            out.push('\n');
        }
    }
    out
}

fn render_milestones_md(project: &MilestoneProject) -> String {
    let mut out = format!("# {} — Milestone Tracker\n\n", project.title);
    for (idx, m) in project.milestones.iter().enumerate() {
        out.push_str(&format!("## M{} · {}\n\n", idx + 1, m.title));
        for check in &m.acceptance_checks {
            out.push_str(&format!("- [ ] {check}\n"));
        }
        out.push('\n');
    }
    out
}

fn starter_files_for_template(
    project: &MilestoneProject,
    template: AllowlistedTestRunner,
) -> Vec<(String, String)> {
    let mut files = vec![
        ("README.md".to_string(), render_project_readme(project, template)),
        ("MILESTONES.md".to_string(), render_milestones_md(project)),
        (
            ".gitignore".to_string(),
            "node_modules/\ntarget/\ndist/\n__pycache__/\n.pytest_cache/\n.venv/\n".to_string(),
        ),
    ];

    let safe_ident: String = project
        .id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    let first_title = project
        .milestones
        .first()
        .map(|m| m.title.as_str())
        .unwrap_or("Milestone 1");

    match template {
        AllowlistedTestRunner::Pytest => {
            files.push((
                "solution.py".to_string(),
                format!(
                    "\"\"\"Starter module for {title}.\"\"\"\n\n\ndef milestone_ready() -> bool:\n    # Implement Milestone 1: {first_title}\n    return False\n",
                    title = project.title
                ),
            ));
            files.push((
                "tests/test_milestones.py".to_string(),
                format!(
                    "from solution import milestone_ready\n\n\ndef test_milestone_one():\n    \"\"\"{first_title}\"\"\"\n    assert milestone_ready() is True\n"
                ),
            ));
        }
        AllowlistedTestRunner::Vitest => {
            files.push((
                "package.json".to_string(),
                format!(
                    "{{\n  \"name\": \"{}\",\n  \"private\": true,\n  \"type\": \"module\",\n  \"scripts\": {{\n    \"test\": \"vitest run\"\n  }},\n  \"devDependencies\": {{\n    \"vitest\": \"^3.0.0\"\n  }}\n}}\n",
                    project.id
                ),
            ));
            files.push((
                "src/solution.ts".to_string(),
                format!(
                    "// Starter implementation for {title}\nexport function milestoneReady(): boolean {{\n  // Implement Milestone 1: {first_title}\n  return false;\n}}\n",
                    title = project.title
                ),
            ));
            files.push((
                "tests/milestones.test.ts".to_string(),
                format!(
                    "import {{ describe, expect, it }} from \"vitest\";\nimport {{ milestoneReady }} from \"../src/solution\";\n\ndescribe(\"{title}\", () => {{\n  it(\"completes {first_title}\", () => {{\n    expect(milestoneReady()).toBe(true);\n  }});\n}});\n",
                    title = project.title
                ),
            ));
        }
        AllowlistedTestRunner::NpmTest => {
            files.push((
                "package.json".to_string(),
                format!(
                    "{{\n  \"name\": \"{}\",\n  \"private\": true,\n  \"type\": \"module\",\n  \"scripts\": {{\n    \"test\": \"node --test\"\n  }}\n}}\n",
                    project.id
                ),
            ));
            files.push((
                "src/solution.mjs".to_string(),
                format!(
                    "// Starter implementation for {title}\nexport function milestoneReady() {{\n  // Implement Milestone 1: {first_title}\n  return false;\n}}\n",
                    title = project.title
                ),
            ));
            files.push((
                "test/milestones.test.mjs".to_string(),
                format!(
                    "import test from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport {{ milestoneReady }} from \"../src/solution.mjs\";\n\ntest(\"{first_title}\", () => {{\n  assert.equal(milestoneReady(), true);\n}});\n"
                ),
            ));
        }
        AllowlistedTestRunner::CargoTest => {
            files.push((
                "Cargo.toml".to_string(),
                format!(
                    "[package]\nname = \"{safe_ident}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n"
                ),
            ));
            files.push((
                "src/lib.rs".to_string(),
                format!(
                    "// Starter implementation for {title}\npub fn milestone_ready() -> bool {{\n    // Implement Milestone 1: {first_title}\n    false\n}}\n\n#[cfg(test)]\nmod tests {{\n    use super::*;\n\n    #[test]\n    fn milestone_one() {{\n        assert!(milestone_ready());\n    }}\n}}\n",
                    title = project.title
                ),
            ));
        }
        AllowlistedTestRunner::GoTest => {
            files.push((
                "go.mod".to_string(),
                format!("module atelier/{}\n\ngo 1.22\n", project.id),
            ));
            files.push((
                "solution.go".to_string(),
                format!(
                    "package solution\n\n// MilestoneReady implements Milestone 1: {first_title}\nfunc MilestoneReady() bool {{\n\treturn false\n}}\n"
                ),
            ));
            files.push((
                "solution_test.go".to_string(),
                format!(
                    "package solution\n\nimport \"testing\"\n\nfunc TestMilestoneOne(t *testing.T) {{\n\tif !MilestoneReady() {{\n\t\tt.Fatalf(\"expected Milestone 1 ({first_title}) to pass\")\n\t}}\n}}\n"
                ),
            ));
        }
    }

    files
}

pub fn scaffold_project_workspace(
    req: &ScaffoldWorkspaceRequest,
) -> Result<ScaffoldWorkspaceResult, String> {
    let canonical_root = validate_scaffold_target_dir(&req.local_path)?;
    let files = starter_files_for_template(&req.project, req.template);
    let mut created_files = Vec::new();
    let mut skipped_files = Vec::new();

    for (rel_path, content) in files {
        let target = resolve_confined_child_file(&canonical_root, &rel_path)?;
        if target.exists() && !req.overwrite {
            skipped_files.push(rel_path);
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create directory for {rel_path}: {e}"))?;
        }
        fs::write(&target, content)
            .map_err(|e| format!("Failed to write starter file {rel_path}: {e}"))?;
        created_files.push(rel_path);
    }

    Ok(ScaffoldWorkspaceResult {
        workspace_path: canonical_root.to_string_lossy().into_owned(),
        created_files,
        skipped_files,
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AllowlistedCommandSpec {
    pub program: String,
    pub args: Vec<String>,
    pub command_label: String,
}

/// Builds a strictly allowlisted argv specification without any shell interpolation.
pub fn build_allowlisted_command(
    canonical_root: &Path,
    runner: AllowlistedTestRunner,
    raw_filter: Option<&str>,
) -> Result<AllowlistedCommandSpec, String> {
    let filter = sanitize_test_filter(raw_filter)?;
    let (program, mut args) = match runner {
        AllowlistedTestRunner::Pytest => ("pytest".to_string(), vec!["-q".to_string()]),
        AllowlistedTestRunner::Vitest => {
            let local_bin = if cfg!(windows) {
                canonical_root.join("node_modules/.bin/vitest.cmd")
            } else {
                canonical_root.join("node_modules/.bin/vitest")
            };
            let use_local = fs::canonicalize(&local_bin)
                .ok()
                .filter(|p| p.starts_with(canonical_root) && p.is_file());
            if let Some(bin) = use_local {
                (bin.to_string_lossy().into_owned(), vec!["run".to_string()])
            } else {
                (
                    "npx".to_string(),
                    vec!["--no-install".to_string(), "vitest".to_string(), "run".to_string()],
                )
            }
        }
        AllowlistedTestRunner::CargoTest => ("cargo".to_string(), vec!["test".to_string()]),
        AllowlistedTestRunner::GoTest => (
            "go".to_string(),
            vec!["test".to_string(), "./...".to_string()],
        ),
        AllowlistedTestRunner::NpmTest => ("npm".to_string(), vec!["test".to_string()]),
    };

    if let Some(ref f) = filter {
        match runner {
            AllowlistedTestRunner::Pytest => {
                args.push("-k".to_string());
                args.push(f.clone());
            }
            AllowlistedTestRunner::Vitest => {
                args.push("-t".to_string());
                args.push(f.clone());
            }
            AllowlistedTestRunner::CargoTest => {
                args.push(f.clone());
            }
            AllowlistedTestRunner::GoTest => {
                args.push("-run".to_string());
                args.push(f.clone());
            }
            AllowlistedTestRunner::NpmTest => {
                // npm test forwards arguments via `--`; skip injecting arbitrary flags.
            }
        }
    }

    let command_label = match filter {
        Some(f) if runner != AllowlistedTestRunner::NpmTest => {
            format!("{} ({f})", runner.display_name())
        }
        _ => runner.display_name().to_string(),
    };

    Ok(AllowlistedCommandSpec {
        program,
        args,
        command_label,
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunProjectTestsRequest {
    pub local_path: String,
    pub runner: String,
    #[serde(default)]
    pub test_filter: Option<String>,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum ProjectTestEvent {
    Started {
        runner: AllowlistedTestRunner,
        command_label: String,
        workspace_path: String,
        timestamp: String,
    },
    Output {
        stream: String,
        chunk: String,
        timestamp: String,
    },
    Completed {
        runner: AllowlistedTestRunner,
        command_label: String,
        passed: bool,
        exit_code: Option<i32>,
        output: String,
        duration_ms: u64,
        truncated: bool,
        timestamp: String,
    },
    Failed {
        error: String,
        timestamp: String,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTestRunResult {
    pub runner: AllowlistedTestRunner,
    pub command_label: String,
    pub passed: bool,
    pub exit_code: Option<i32>,
    pub output: String,
    pub duration_ms: u64,
    pub truncated: bool,
    pub ran_at: String,
}

pub async fn run_allowlisted_project_tests<F>(
    req: &RunProjectTestsRequest,
    mut emit: F,
) -> Result<ProjectTestRunResult, String>
where
    F: FnMut(ProjectTestEvent),
{
    let runner = parse_allowlisted_runner(&req.runner)?;
    let canonical_root = validate_workspace_root(&req.local_path)?;
    let spec = build_allowlisted_command(&canonical_root, runner, req.test_filter.as_deref())?;
    let timeout_secs = req
        .timeout_secs
        .unwrap_or(DEFAULT_TEST_TIMEOUT_SECS)
        .clamp(1, MAX_TEST_TIMEOUT_SECS);

    emit(ProjectTestEvent::Started {
        runner,
        command_label: spec.command_label.clone(),
        workspace_path: canonical_root.to_string_lossy().into_owned(),
        timestamp: now_timestamp(),
    });

    let started = Instant::now();
    let program =
        find_binary_on_path(&spec.program).unwrap_or_else(|| PathBuf::from(&spec.program));
    let mut cmd = Command::new(without_verbatim_prefix(&program));
    cmd.args(&spec.args)
        .current_dir(without_verbatim_prefix(&canonical_root))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let mut child = cmd.spawn().map_err(|err| {
        let msg = format!(
            "Failed to launch `{}` in workspace (is it installed on PATH?): {err}",
            spec.program
        );
        emit(ProjectTestEvent::Failed {
            error: msg.clone(),
            timestamp: now_timestamp(),
        });
        msg
    })?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(String, String)>();

    if let Some(out) = stdout {
        let tx_out = tx.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(out).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if tx_out.send(("stdout".to_string(), format!("{line}\n"))).is_err() {
                    break;
                }
            }
        });
    }
    if let Some(err) = stderr {
        let tx_err = tx.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(err).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if tx_err.send(("stderr".to_string(), format!("{line}\n"))).is_err() {
                    break;
                }
            }
        });
    }
    drop(tx);

    let mut combined = String::new();
    let mut truncated = false;
    let deadline = tokio::time::sleep(Duration::from_secs(timeout_secs));
    tokio::pin!(deadline);

    let mut timed_out = false;
    let mut status_opt = None;

    loop {
        tokio::select! {
            maybe_chunk = rx.recv() => {
                match maybe_chunk {
                    Some((stream, chunk)) => {
                        if combined.len() < MAX_TEST_OUTPUT_BYTES {
                            let remaining = MAX_TEST_OUTPUT_BYTES - combined.len();
                            if chunk.len() <= remaining {
                                combined.push_str(&chunk);
                            } else {
                                let slice: String = chunk.chars().take(remaining).collect();
                                combined.push_str(&slice);
                                truncated = true;
                            }
                        } else {
                            truncated = true;
                        }
                        emit(ProjectTestEvent::Output {
                            stream,
                            chunk,
                            timestamp: now_timestamp(),
                        });
                    }
                    None => {
                        if status_opt.is_some() {
                            break;
                        }
                        status_opt = Some(child.wait().await.map_err(|e| format!("Failed waiting for test process: {e}"))?);
                        break;
                    }
                }
            }
            _ = &mut deadline => {
                timed_out = true;
                let _ = child.kill().await;
                break;
            }
        }
    }

    if timed_out {
        let notice = format!("\n[atelier] Test run timed out after {timeout_secs}s and was terminated.\n");
        combined.push_str(&notice);
        emit(ProjectTestEvent::Output {
            stream: "stderr".to_string(),
            chunk: notice,
            timestamp: now_timestamp(),
        });
    }

    let exit_code = if timed_out {
        None
    } else {
        match status_opt {
            Some(st) => st.code(),
            None => child.wait().await.ok().and_then(|s| s.code()),
        }
    };
    let passed = !timed_out && exit_code == Some(0);
    let duration_ms = started.elapsed().as_millis() as u64;
    let ran_at = now_timestamp();

    emit(ProjectTestEvent::Completed {
        runner,
        command_label: spec.command_label.clone(),
        passed,
        exit_code,
        output: combined.clone(),
        duration_ms,
        truncated,
        timestamp: ran_at.clone(),
    });

    Ok(ProjectTestRunResult {
        runner,
        command_label: spec.command_label,
        passed,
        exit_code,
        output: combined,
        duration_ms,
        truncated,
        ran_at,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDiffSnapshot {
    pub workspace_path: String,
    pub is_git_repo: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    pub changed_files: Vec<String>,
    pub diff_stat: String,
    pub diff_text: String,
    pub truncated: bool,
    pub total_bytes: usize,
}

fn is_probably_text_file(bytes: &[u8]) -> bool {
    let sample = &bytes[..bytes.len().min(2048)];
    !sample.contains(&0)
}

fn append_capped(buf: &mut String, text: &str, truncated: &mut bool) {
    if buf.len() >= MAX_DIFF_BYTES {
        *truncated = true;
        return;
    }
    let remaining = MAX_DIFF_BYTES - buf.len();
    if text.len() <= remaining {
        buf.push_str(text);
    } else {
        let mut end = remaining;
        while end > 0 && !text.is_char_boundary(end) {
            end -= 1;
        }
        buf.push_str(&text[..end]);
        buf.push_str("\n... [diff truncated at 24 KB read-only safety cap]\n");
        *truncated = true;
    }
}

fn read_confined_text_file(canonical_root: &Path, candidate: &Path) -> Option<String> {
    let meta = fs::symlink_metadata(candidate).ok()?;
    if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > 128 * 1024 {
        return None;
    }
    let resolved = fs::canonicalize(candidate).ok()?;
    if !resolved.starts_with(canonical_root) {
        return None;
    }
    let bytes = fs::read(&resolved).ok()?;
    if !is_probably_text_file(&bytes) {
        return None;
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn collect_non_git_files(
    dir: &Path,
    canonical_root: &Path,
    depth: usize,
    out: &mut Vec<PathBuf>,
) {
    if depth > 4 || out.len() >= 12 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    paths.sort();
    for path in paths {
        if out.len() >= 12 {
            break;
        }
        let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if name.starts_with('.') || IGNORED_DIRS.contains(&name) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let Ok(resolved) = fs::canonicalize(&path) else {
            continue;
        };
        if !resolved.starts_with(canonical_root) {
            continue;
        }
        if meta.is_file() {
            out.push(resolved);
        } else if meta.is_dir() {
            collect_non_git_files(&resolved, canonical_root, depth + 1, out);
        }
    }
}

/// Strictly read-only diff/source collector confined to `raw_path`.
pub fn collect_workspace_diff(raw_path: &str) -> Result<WorkspaceDiffSnapshot, String> {
    let canonical_root = validate_workspace_root(raw_path)?;
    let (is_git_repo, branch) = probe_git_info(&canonical_root);

    let mut changed_files = Vec::new();
    let mut seen_files = HashSet::new();
    let mut diff_text = String::new();
    let mut truncated = false;

    if is_git_repo {
        let status_out = std::process::Command::new("git")
            .arg("-C")
            .arg(&canonical_root)
            .args(["status", "--porcelain", "--untracked-files=normal"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output()
            .map_err(|e| format!("Failed to inspect git status: {e}"))?;

        let status_str = String::from_utf8_lossy(&status_out.stdout);
        let mut untracked = Vec::new();
        for line in status_str.lines() {
            if line.len() < 4 {
                continue;
            }
            let code = &line[..2];
            let file_part = line[3..].trim().trim_matches('"');
            let rel = file_part
                .split(" -> ")
                .last()
                .unwrap_or(file_part)
                .to_string();
            if seen_files.insert(rel.clone()) {
                changed_files.push(rel.clone());
            }
            if code == "??" {
                untracked.push(rel);
            }
        }

        // Prefer diff against HEAD (covers staged + unstaged); fallback to working-tree diff if unborn HEAD.
        let head_diff = std::process::Command::new("git")
            .arg("-C")
            .arg(&canonical_root)
            .args(["diff", "HEAD", "--no-color", "--unified=3"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output();

        let raw_diff = match head_diff {
            Ok(out) if out.status.success() => String::from_utf8_lossy(&out.stdout).into_owned(),
            _ => std::process::Command::new("git")
                .arg("-C")
                .arg(&canonical_root)
                .args(["diff", "--no-color", "--unified=3"])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .output()
                .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
                .unwrap_or_default(),
        };

        if !raw_diff.trim().is_empty() {
            append_capped(&mut diff_text, &raw_diff, &mut truncated);
        }

        // Append bounded previews of untracked text files so new implementations are audited too.
        for rel in untracked.into_iter().take(8) {
            let candidate = canonical_root.join(&rel);
            if let Some(content) = read_confined_text_file(&canonical_root, &candidate) {
                let header = format!("\n--- /dev/null\n+++ b/{rel} (untracked)\n");
                append_capped(&mut diff_text, &header, &mut truncated);
                append_capped(&mut diff_text, &content, &mut truncated);
                if !content.ends_with('\n') {
                    append_capped(&mut diff_text, "\n", &mut truncated);
                }
            }
        }

        let diff_stat = if changed_files.is_empty() {
            "Clean working tree (no uncommitted diff)".to_string()
        } else {
            format!(
                "{} changed file{}",
                changed_files.len(),
                if changed_files.len() == 1 { "" } else { "s" }
            )
        };

        let total_bytes = diff_text.len();
        return Ok(WorkspaceDiffSnapshot {
            workspace_path: canonical_root.to_string_lossy().into_owned(),
            is_git_repo: true,
            branch,
            changed_files,
            diff_stat,
            diff_text,
            truncated,
            total_bytes,
        });
    }

    // Non-git workspace: read-only bounded snapshot of local source files.
    let mut files = Vec::new();
    collect_non_git_files(&canonical_root, &canonical_root, 0, &mut files);
    for file in files {
        let rel = file
            .strip_prefix(&canonical_root)
            .unwrap_or(&file)
            .to_string_lossy()
            .into_owned();
        changed_files.push(rel.clone());
        if let Some(content) = read_confined_text_file(&canonical_root, &file) {
            let header = format!("\n=== {rel} ===\n");
            append_capped(&mut diff_text, &header, &mut truncated);
            append_capped(&mut diff_text, &content, &mut truncated);
            if !content.ends_with('\n') {
                append_capped(&mut diff_text, "\n", &mut truncated);
            }
        }
    }

    let diff_stat = if changed_files.is_empty() {
        "Empty folder (no source files found)".to_string()
    } else {
        format!(
            "{} local source file{} (non-git snapshot)",
            changed_files.len(),
            if changed_files.len() == 1 { "" } else { "s" }
        )
    };
    let total_bytes = diff_text.len();

    Ok(WorkspaceDiffSnapshot {
        workspace_path: canonical_root.to_string_lossy().into_owned(),
        is_git_repo: false,
        branch: None,
        changed_files,
        diff_stat,
        diff_text,
        truncated,
        total_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest_schema::ProjectMilestone;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempWorkspace {
        path: PathBuf,
    }

    impl TempWorkspace {
        fn new(prefix: &str) -> Self {
            let id = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "atelier-proj-ws-{prefix}-{}-{id}",
                std::process::id()
            ));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).expect("create temp workspace");
            Self { path }
        }
    }

    impl Drop for TempWorkspace {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    fn sample_project() -> MilestoneProject {
        MilestoneProject {
            id: "proj-01-eval".to_string(),
            title: "Retrieval Eval Harness".to_string(),
            unlocks_after_chapter_id: "ch-01-lexical".to_string(),
            estimated_minutes: 90,
            brief: "Measure recall@k and MRR.".to_string(),
            supports_local_workspace: true,
            milestones: vec![ProjectMilestone {
                id: "labeled-queries".to_string(),
                title: "Label 20 Queries".to_string(),
                brief: "Build a labeled query set.".to_string(),
                acceptance_checks: vec!["At least 20 labeled queries".to_string()],
                rubric: vec!["Handles zero-hit queries cleanly".to_string()],
            }],
        }
    }

    #[test]
    fn rejects_non_allowlisted_runners_and_shell_injection() {
        for bad in [
            "sh",
            "bash",
            "rm -rf /",
            "pytest; rm -rf /",
            "npm test && whoami",
            "vitest | cat /etc/passwd",
            "cargo test $(id)",
            "python -c 'import os'",
            "",
        ] {
            assert!(
                parse_allowlisted_runner(bad).is_err(),
                "expected rejection for runner: {bad}"
            );
        }

        assert_eq!(
            parse_allowlisted_runner("pytest").unwrap(),
            AllowlistedTestRunner::Pytest
        );
        assert_eq!(
            parse_allowlisted_runner("cargo-test").unwrap(),
            AllowlistedTestRunner::CargoTest
        );
    }

    #[test]
    fn rejects_shell_metacharacters_and_flag_injection_in_test_filter() {
        for bad in [
            "--eval=process.exit(1)",
            "-c",
            "foo; rm -rf /",
            "foo && whoami",
            "foo | cat",
            "$(whoami)",
            "`id`",
            "../secret",
            "test\nrm",
        ] {
            assert!(
                sanitize_test_filter(Some(bad)).is_err(),
                "expected rejection for filter: {bad}"
            );
        }

        assert_eq!(
            sanitize_test_filter(Some("milestone_one")).unwrap(),
            Some("milestone_one".to_string())
        );
        assert_eq!(sanitize_test_filter(Some("   ")).unwrap(), None);
    }

    #[test]
    fn enforces_workspace_path_confinement_and_blocks_system_roots() {
        assert!(validate_workspace_root("").is_err());
        assert!(validate_workspace_root("/").is_err());
        assert!(validate_workspace_root("/etc").is_err());
        assert!(validate_workspace_root("/tmp/../etc").is_err());
        assert!(validate_workspace_root("/tmp/has\0null").is_err());

        let ws = TempWorkspace::new("confine");
        let canonical = validate_workspace_root(&ws.path.to_string_lossy()).unwrap();
        assert!(resolve_confined_child_file(&canonical, "../escape.txt").is_err());
        assert!(resolve_confined_child_file(&canonical, "/etc/passwd").is_err());
        assert!(resolve_confined_child_file(&canonical, "src/solution.ts").is_ok());

        #[cfg(unix)]
        {
            let outside = TempWorkspace::new("outside");
            let link = canonical.join("escape-dir");
            std::os::unix::fs::symlink(&outside.path, &link).expect("create symlink");
            assert!(resolve_confined_child_file(&canonical, "escape-dir/pwn.txt").is_err());
        }
    }

    #[test]
    fn scaffolds_starter_files_without_overwriting_existing_work() {
        let ws = TempWorkspace::new("scaffold");
        let target = ws.path.join("eval-harness");
        let req = ScaffoldWorkspaceRequest {
            local_path: target.to_string_lossy().into_owned(),
            project: sample_project(),
            template: AllowlistedTestRunner::NpmTest,
            overwrite: false,
        };
        let first = scaffold_project_workspace(&req).expect("first scaffold");
        assert!(first.created_files.contains(&"README.md".to_string()));
        assert!(first.created_files.contains(&"src/solution.mjs".to_string()));
        assert!(first.skipped_files.is_empty());

        fs::write(target.join("src/solution.mjs"), "// learner edit\n").unwrap();
        let second = scaffold_project_workspace(&req).expect("second scaffold");
        assert!(second.created_files.is_empty());
        assert!(second.skipped_files.contains(&"src/solution.mjs".to_string()));
        assert_eq!(
            fs::read_to_string(target.join("src/solution.mjs")).unwrap(),
            "// learner edit\n"
        );

        let inspected = inspect_project_workspace(&target.to_string_lossy()).unwrap();
        assert!(inspected
            .detected_runners
            .contains(&AllowlistedTestRunner::NpmTest));
        assert!(inspected.file_count >= 5);
    }

    #[test]
    fn collects_read_only_git_diff_and_caps_oversized_payloads() {
        let ws = TempWorkspace::new("git-diff");
        let run_git = |args: &[&str]| {
            std::process::Command::new("git")
                .arg("-C")
                .arg(&ws.path)
                .args(args)
                .env("GIT_AUTHOR_NAME", "Atelier Test")
                .env("GIT_AUTHOR_EMAIL", "test@atelier.local")
                .env("GIT_COMMITTER_NAME", "Atelier Test")
                .env("GIT_COMMITTER_EMAIL", "test@atelier.local")
                .output()
                .expect("run git")
        };

        assert!(run_git(&["init"]).status.success());
        fs::write(ws.path.join("solution.py"), "def score():\n    return 0\n").unwrap();
        assert!(run_git(&["add", "."]).status.success());
        assert!(run_git(&["commit", "-m", "init"]).status.success());

        // Modify tracked file and add a large untracked file to test read-only cap.
        fs::write(ws.path.join("solution.py"), "def score():\n    return 1\n").unwrap();
        fs::write(ws.path.join("large_notes.txt"), "x".repeat(MAX_DIFF_BYTES + 4096)).unwrap();

        let snap = collect_workspace_diff(&ws.path.to_string_lossy()).expect("collect diff");
        assert!(snap.is_git_repo);
        assert!(snap.changed_files.contains(&"solution.py".to_string()));
        assert!(snap.changed_files.contains(&"large_notes.txt".to_string()));
        assert!(snap.diff_text.contains("+    return 1"));
        assert!(snap.truncated);
        assert!(snap.total_bytes <= MAX_DIFF_BYTES + 128);
    }

    #[tokio::test]
    async fn runs_allowlisted_npm_test_confined_to_workspace_and_streams_output() {
        let ws = TempWorkspace::new("run-npm");
        fs::write(
            ws.path.join("package.json"),
            r#"{"name":"demo","private":true,"scripts":{"test":"node -e \"console.log('ATELIER_TEST_OK')\""}}"#,
        )
        .unwrap();

        let mut events = Vec::new();
        let res = run_allowlisted_project_tests(
            &RunProjectTestsRequest {
                local_path: ws.path.to_string_lossy().into_owned(),
                runner: "npm-test".to_string(),
                test_filter: None,
                timeout_secs: Some(20),
            },
            |ev| events.push(ev),
        )
        .await
        .expect("run npm test");

        assert!(res.passed, "output: {}", res.output);
        assert_eq!(res.exit_code, Some(0));
        assert!(res.output.contains("ATELIER_TEST_OK"));
        assert!(events
            .iter()
            .any(|e| matches!(e, ProjectTestEvent::Started { .. })));
        assert!(events
            .iter()
            .any(|e| matches!(e, ProjectTestEvent::Completed { passed: true, .. })));
    }
}
