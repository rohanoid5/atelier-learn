use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use crate::profile::Profile;

/// OS Keychain service identifier for all Atelier Learn AI credentials.
pub const KEYRING_SERVICE: &str = "com.atelier.learn";
const SANDBOX_KEYRING_SERVICE: &str = "com.atelier.learn.sandbox";

const PROVIDER_CONFIG_FILENAME: &str = "provider-config.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum AuthMode {
    #[default]
    GithubCopilot,
    Claude,
    Opencode,
    Codex,
    Byok,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CliAgentKind {
    Claude,
    Opencode,
    Codex,
}

impl CliAgentKind {
    pub fn binary_name(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Opencode => "opencode",
            Self::Codex => "codex",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::Claude => "Claude Code",
            Self::Opencode => "OpenCode",
            Self::Codex => "Codex",
        }
    }

    pub fn keychain_account(self) -> &'static str {
        match self {
            Self::Claude => "cli:claude",
            Self::Opencode => "cli:opencode",
            Self::Codex => "cli:codex",
        }
    }

    pub fn default_model(self) -> &'static str {
        match self {
            Self::Claude => "claude-sonnet-4-5",
            Self::Opencode => "",
            Self::Codex => "gpt-5.3-codex",
        }
    }

    pub fn install_hint(self) -> &'static str {
        match self {
            Self::Claude => "npm i -g @anthropic-ai/claude-code",
            Self::Opencode => "npm i -g opencode-ai",
            Self::Codex => "npm i -g @openai/codex",
        }
    }

    pub fn env_api_key_name(self) -> Option<&'static str> {
        match self {
            Self::Claude => Some("ANTHROPIC_API_KEY"),
            Self::Opencode => None,
            Self::Codex => Some("OPENAI_API_KEY"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum ByokProviderKind {
    #[default]
    Anthropic,
    Openai,
    Gemini,
    Ollama,
}

impl ByokProviderKind {
    pub fn keychain_account(self) -> &'static str {
        match self {
            Self::Anthropic => "byok:anthropic",
            Self::Openai => "byok:openai",
            Self::Gemini => "byok:gemini",
            Self::Ollama => "byok:ollama",
        }
    }

    pub fn default_model(self) -> &'static str {
        match self {
            Self::Anthropic => "claude-sonnet-4-5",
            Self::Openai => "gpt-4.1",
            Self::Gemini => "gemini-2.5-pro",
            Self::Ollama => "qwen2.5-coder:14b",
        }
    }

    pub fn default_endpoint(self) -> Option<&'static str> {
        match self {
            Self::Anthropic => Some("https://api.anthropic.com"),
            Self::Openai => Some("https://api.openai.com/v1"),
            Self::Gemini => Some("https://generativelanguage.googleapis.com/v1beta/openai"),
            Self::Ollama => Some("http://localhost:11434"),
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::Anthropic => "Anthropic",
            Self::Openai => "OpenAI",
            Self::Gemini => "Gemini / Compatible",
            Self::Ollama => "Local Ollama",
        }
    }

    pub fn requires_api_key(self) -> bool {
        !matches!(self, Self::Ollama)
    }
}

/// Non-secret provider configuration persisted in `$APPDATA/provider-config.json`.
/// Secrets (API keys, OAuth tokens) are NEVER serialized here or in SQLite.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSettings {
    pub auth_mode: AuthMode,
    pub byok_provider: ByokProviderKind,
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub endpoint_url: Option<String>,
}

impl Default for ProviderSettings {
    fn default() -> Self {
        Self {
            auth_mode: AuthMode::GithubCopilot,
            byok_provider: ByokProviderKind::Anthropic,
            model: ByokProviderKind::Anthropic.default_model().to_string(),
            endpoint_url: None,
        }
    }
}

impl ProviderSettings {
    pub fn active_keychain_account(&self) -> &'static str {
        match self.auth_mode {
            AuthMode::GithubCopilot => "github-copilot:oauth",
            AuthMode::Claude => CliAgentKind::Claude.keychain_account(),
            AuthMode::Opencode => CliAgentKind::Opencode.keychain_account(),
            AuthMode::Codex => CliAgentKind::Codex.keychain_account(),
            AuthMode::Byok => self.byok_provider.keychain_account(),
        }
    }

    pub fn provider_label(&self) -> String {
        match self.auth_mode {
            AuthMode::GithubCopilot => {
                if self.model.trim().is_empty() {
                    "GitHub Copilot".to_string()
                } else {
                    format!("GitHub Copilot · {}", self.model.trim())
                }
            }
            AuthMode::Claude => {
                if self.model.trim().is_empty() {
                    "Claude Code CLI".to_string()
                } else {
                    format!("Claude Code · {}", self.model.trim())
                }
            }
            AuthMode::Opencode => {
                if self.model.trim().is_empty() {
                    "OpenCode CLI".to_string()
                } else {
                    format!("OpenCode · {}", self.model.trim())
                }
            }
            AuthMode::Codex => {
                if self.model.trim().is_empty() {
                    "Codex CLI".to_string()
                } else {
                    format!("Codex · {}", self.model.trim())
                }
            }
            AuthMode::Byok => {
                let model = if self.model.trim().is_empty() {
                    self.byok_provider.default_model()
                } else {
                    self.model.trim()
                };
                format!("{} · {model}", self.byok_provider.display_name())
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProviderInput {
    pub auth_mode: AuthMode,
    pub byok_provider: ByokProviderKind,
    pub model: String,
    #[serde(default)]
    pub endpoint_url: Option<String>,
    /// Secret API key or token; persisted strictly to OS Keychain and never echoed back.
    #[serde(default)]
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopilotAuthStatus {
    pub cli_found: bool,
    pub cli_path: Option<String>,
    pub authenticated: bool,
    pub login: Option<String>,
    pub status_message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CliAgentStatus {
    pub cli_found: bool,
    pub cli_path: Option<String>,
    pub version: Option<String>,
    pub authenticated: bool,
    pub status_message: String,
    pub install_hint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatusResponse {
    pub settings: ProviderSettings,
    pub has_stored_secret: bool,
    pub stored_secret_account: String,
    pub copilot: CopilotAuthStatus,
    #[serde(default)]
    pub claude: CliAgentStatus,
    #[serde(default)]
    pub opencode: CliAgentStatus,
    #[serde(default)]
    pub codex: CliAgentStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopilotOAuthResult {
    pub started: bool,
    pub authenticated: bool,
    pub login: Option<String>,
    pub message: String,
    pub command_hint: Option<String>,
}

/// Abstract secret storage backend so production uses the OS Keychain (`keyring`)
/// while unit tests use an isolated in-memory store.
pub trait SecretStore: Send + Sync {
    fn set_secret(&self, account: &str, secret: &str) -> Result<(), String>;
    fn get_secret(&self, account: &str) -> Result<Option<String>, String>;
    fn delete_secret(&self, account: &str) -> Result<(), String>;
}

/// Production OS Keychain vault backed by the `keyring` crate under `"com.atelier.learn"`.
/// The debug sandbox uses its own service so it never sees or changes real credentials.
#[derive(Debug, Clone, Copy)]
pub struct OsKeyringStore {
    service: &'static str,
}

impl OsKeyringStore {
    pub fn for_profile(profile: Profile) -> Self {
        Self {
            service: match profile {
                Profile::Real => KEYRING_SERVICE,
                Profile::Sandbox => SANDBOX_KEYRING_SERVICE,
            },
        }
    }
}

impl SecretStore for OsKeyringStore {
    fn set_secret(&self, account: &str, secret: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(self.service, account)
            .map_err(|e| format!("Failed to initialize OS Keychain entry ({account}): {e}"))?;
        entry
            .set_password(secret)
            .map_err(|e| format!("Failed to store credential in OS Keychain ({account}): {e}"))
    }

    fn get_secret(&self, account: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(self.service, account)
            .map_err(|e| format!("Failed to initialize OS Keychain entry ({account}): {e}"))?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!(
                "Failed to retrieve credential from OS Keychain ({account}): {e}"
            )),
        }
    }

    fn delete_secret(&self, account: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(self.service, account)
            .map_err(|e| format!("Failed to initialize OS Keychain entry ({account}): {e}"))?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!(
                "Failed to delete credential from OS Keychain ({account}): {e}"
            )),
        }
    }
}

/// Thread-safe in-memory secret store for deterministic unit testing.
#[derive(Debug, Default, Clone)]
pub struct MemorySecretStore {
    entries: Arc<Mutex<HashMap<String, String>>>,
}

impl SecretStore for MemorySecretStore {
    fn set_secret(&self, account: &str, secret: &str) -> Result<(), String> {
        let mut guard = self
            .entries
            .lock()
            .map_err(|_| "Secret store lock poisoned".to_string())?;
        guard.insert(account.to_string(), secret.to_string());
        Ok(())
    }

    fn get_secret(&self, account: &str) -> Result<Option<String>, String> {
        let guard = self
            .entries
            .lock()
            .map_err(|_| "Secret store lock poisoned".to_string())?;
        Ok(guard.get(account).cloned())
    }

    fn delete_secret(&self, account: &str) -> Result<(), String> {
        let mut guard = self
            .entries
            .lock()
            .map_err(|_| "Secret store lock poisoned".to_string())?;
        guard.remove(account);
        Ok(())
    }
}

pub const KEYCHAIN_ACCOUNTS: &[&str] = &[
    "github-copilot:oauth",
    "cli:claude",
    "cli:opencode",
    "cli:codex",
    "byok:anthropic",
    "byok:openai",
    "byok:gemini",
    "byok:ollama",
];

pub fn is_valid_keychain_account(account: &str) -> bool {
    KEYCHAIN_ACCOUNTS.contains(&account)
}

pub fn has_provider_config(app_data_dir: &Path) -> bool {
    app_data_dir.join(PROVIDER_CONFIG_FILENAME).is_file()
}

pub fn load_provider_settings(app_data_dir: &Path) -> ProviderSettings {
    let path = app_data_dir.join(PROVIDER_CONFIG_FILENAME);
    let Ok(raw) = fs::read_to_string(&path) else {
        return ProviderSettings::default();
    };
    serde_json::from_str::<ProviderSettings>(&raw).unwrap_or_default()
}

pub fn save_provider_settings_and_secret(
    app_data_dir: &Path,
    store: &dyn SecretStore,
    input: &SaveProviderInput,
) -> Result<ProviderSettings, String> {
    let normalized_endpoint = input
        .endpoint_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.trim_end_matches('/').to_string());

    if let Some(ref url) = normalized_endpoint {
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return Err(format!(
                "Endpoint URL must start with http:// or https:// (got \"{url}\")"
            ));
        }
    }

    let normalized_model = {
        let trimmed = input.model.trim();
        if trimmed.is_empty() {
            match input.auth_mode {
                AuthMode::GithubCopilot => "gpt-5".to_string(),
                AuthMode::Claude => CliAgentKind::Claude.default_model().to_string(),
                AuthMode::Opencode => CliAgentKind::Opencode.default_model().to_string(),
                AuthMode::Codex => CliAgentKind::Codex.default_model().to_string(),
                AuthMode::Byok => input.byok_provider.default_model().to_string(),
            }
        } else {
            trimmed.to_string()
        }
    };

    let settings = ProviderSettings {
        auth_mode: input.auth_mode,
        byok_provider: input.byok_provider,
        model: normalized_model,
        endpoint_url: normalized_endpoint,
    };

    // Persist ONLY non-secret metadata to `$APPDATA/provider-config.json`.
    fs::create_dir_all(app_data_dir)
        .map_err(|e| format!("Failed to create app data directory: {e}"))?;
    let serialized = serde_json::to_string_pretty(&settings)
        .map_err(|e| format!("Failed to serialize provider config: {e}"))?;
    fs::write(
        app_data_dir.join(PROVIDER_CONFIG_FILENAME),
        format!("{serialized}\n"),
    )
    .map_err(|e| format!("Failed to write provider config: {e}"))?;

    // Persist secret strictly to OS Keychain ("com.atelier.learn"), never disk or SQLite.
    if let Some(raw_key) = input.api_key.as_deref() {
        let trimmed = raw_key.trim();
        if !trimmed.is_empty() {
            let account = settings.active_keychain_account();
            store.set_secret(account, trimmed)?;
        }
    }

    Ok(settings)
}

pub fn delete_provider_secret(store: &dyn SecretStore, account: &str) -> Result<(), String> {
    if !is_valid_keychain_account(account) {
        return Err(format!("Unsupported keychain account: {account}"));
    }
    store.delete_secret(account)
}

fn candidate_extra_bin_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        dirs.push(home.join(".local").join("bin"));
        dirs.push(home.join("Library").join("pnpm"));
        dirs.push(home.join(".npm-global").join("bin"));
        dirs.push(home.join(".bun").join("bin"));
        dirs.push(home.join(".opencode").join("bin"));
        dirs.push(home.join(".cargo").join("bin"));
    }
    #[cfg(not(windows))]
    {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    dirs
}

/// `PATH` for child processes that start other tools by name.
pub fn path_with_common_bin_dirs(first: Option<&Path>) -> std::ffi::OsString {
    let inherited = std::env::var_os("PATH").unwrap_or_default();
    let dirs = first
        .map(Path::to_path_buf)
        .into_iter()
        .chain(std::env::split_paths(&inherited))
        .chain(candidate_extra_bin_dirs());
    std::env::join_paths(dirs).unwrap_or(inherited)
}

/// npm installs its tools on Windows as `tool.cmd` next to a Unix script named `tool`,
/// which Windows cannot run, so the bare name comes last there.
fn executable_names(binary: &str, windows: bool) -> Vec<String> {
    if windows {
        vec![
            format!("{binary}.exe"),
            format!("{binary}.cmd"),
            binary.to_string(),
        ]
    } else {
        vec![binary.to_string()]
    }
}

/// Removes the `\\?\` prefix that `fs::canonicalize` adds to Windows drive paths.
/// `cmd.exe` rejects it as a working directory and falls back to the Windows folder.
pub fn without_verbatim_prefix(path: &Path) -> PathBuf {
    match path.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

/// Locates an executable binary on `PATH` (with fallback to common user/Homebrew
/// binary directories for macOS GUI bundles where `PATH` is minimal).
pub fn find_binary_on_path(binary: &str) -> Option<PathBuf> {
    let names = executable_names(binary, cfg!(windows));
    let check_dir = |dir: &Path| -> Option<PathBuf> {
        names.iter().map(|name| dir.join(name)).find(|p| p.is_file())
    };

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            if let Some(found) = check_dir(&dir) {
                return Some(found);
            }
        }
    }

    for dir in candidate_extra_bin_dirs() {
        if let Some(found) = check_dir(&dir) {
            return Some(found);
        }
    }

    None
}

fn read_cli_version(binary_path: &Path) -> Option<String> {
    let output = Command::new(binary_path).arg("--version").output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let first_line = text
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .or_else(|| {
            let err_text = String::from_utf8_lossy(&output.stderr);
            err_text
                .lines()
                .map(str::trim)
                .find(|line| !line.is_empty())
                .map(|_| "")
        });
    first_line
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect())
}

fn has_local_cli_session_files(kind: CliAgentKind) -> bool {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return false;
    };
    match kind {
        CliAgentKind::Claude => {
            home.join(".claude").join(".credentials.json").is_file()
                || home.join(".claude.json").is_file()
                || home.join(".claude").is_dir()
        }
        CliAgentKind::Opencode => {
            home.join(".local")
                .join("share")
                .join("opencode")
                .join("auth.json")
                .is_file()
                || home.join(".config").join("opencode").is_dir()
        }
        CliAgentKind::Codex => {
            home.join(".codex").join("auth.json").is_file()
                || home.join(".codex").join("config.toml").is_file()
        }
    }
}

/// Probes local installation and credential readiness for `claude`, `opencode`, or `codex` CLI.
pub fn probe_cli_agent_status(kind: CliAgentKind, store: &dyn SecretStore) -> CliAgentStatus {
    let bin_name = kind.binary_name();
    let display = kind.display_name();
    let install_hint = kind.install_hint().to_string();

    let Some(cli_path) = find_binary_on_path(bin_name) else {
        return CliAgentStatus {
            cli_found: false,
            cli_path: None,
            version: None,
            authenticated: false,
            status_message: format!(
                "{display} CLI (`{bin_name}`) not found on PATH. Install it to enable crash-isolated subprocess execution."
            ),
            install_hint,
        };
    };

    let version = read_cli_version(&cli_path);
    let has_keychain = store
        .get_secret(kind.keychain_account())
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_env_key = kind
        .env_api_key_name()
        .and_then(|env_name| std::env::var(env_name).ok())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_local_session = has_local_cli_session_files(kind);
    let authenticated = has_keychain || has_env_key || has_local_session;

    let version_suffix = version
        .as_deref()
        .map(|v| format!(" ({v})"))
        .unwrap_or_default();

    let status_message = if has_keychain {
        format!("{display} CLI ready{version_suffix} with API key from OS Keychain.")
    } else if has_env_key {
        format!("{display} CLI ready{version_suffix} via environment API key.")
    } else if has_local_session {
        format!("{display} CLI ready{version_suffix} using local CLI credentials.")
    } else {
        format!(
            "{display} CLI detected{version_suffix}. Sign in with `{bin_name}` in your terminal or supply an optional API key below."
        )
    };

    CliAgentStatus {
        cli_found: true,
        cli_path: Some(cli_path.to_string_lossy().into_owned()),
        version,
        authenticated,
        status_message,
        install_hint,
    }
}

/// Probes GitHub Copilot CLI / GitHub CLI authentication status without mutating state.
pub fn probe_copilot_auth_status(store: &dyn SecretStore) -> CopilotAuthStatus {
    let copilot_bin = find_binary_on_path("copilot");
    let gh_bin = find_binary_on_path("gh");
    let cli_path = copilot_bin
        .as_ref()
        .or(gh_bin.as_ref())
        .map(|p| p.to_string_lossy().into_owned());

    // 1. Check stored GitHub OAuth token in OS Keychain or standard env vars.
    let has_keychain_token = store
        .get_secret("github-copilot:oauth")
        .ok()
        .flatten()
        .is_some();
    let has_env_token = std::env::var("COPILOT_GITHUB_TOKEN")
        .or_else(|_| std::env::var("GH_TOKEN"))
        .or_else(|_| std::env::var("GITHUB_TOKEN"))
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);

    // 2. Check `gh auth status` for existing GitHub CLI session login.
    if let Some(gh) = gh_bin {
        if let Ok(output) = Command::new(gh).args(["auth", "status"]).output() {
            if output.status.success() {
                let combined = format!(
                    "{}\n{}",
                    String::from_utf8_lossy(&output.stdout),
                    String::from_utf8_lossy(&output.stderr)
                );
                let login = extract_gh_login(&combined);
                let status_message = if copilot_bin.is_some() {
                    match &login {
                        Some(user) => {
                            format!("Authenticated via GitHub CLI as @{user} (Copilot CLI ready).")
                        }
                        None => "Authenticated via GitHub CLI (Copilot CLI ready).".to_string(),
                    }
                } else {
                    match &login {
                        Some(user) => format!(
                            "Authenticated via GitHub CLI as @{user}. Install GitHub Copilot CLI (`copilot`) for subprocess SDK execution."
                        ),
                        None => "Authenticated via GitHub CLI. Install `copilot` CLI for subprocess SDK execution.".to_string(),
                    }
                };
                return CopilotAuthStatus {
                    cli_found: copilot_bin.is_some(),
                    cli_path,
                    authenticated: true,
                    login,
                    status_message,
                };
            }
        }
    }

    if has_keychain_token || has_env_token {
        return CopilotAuthStatus {
            cli_found: copilot_bin.is_some(),
            cli_path,
            authenticated: true,
            login: None,
            status_message: if copilot_bin.is_some() {
                "GitHub token detected (OS Keychain / environment) with Copilot CLI ready."
                    .to_string()
            } else {
                "GitHub token detected. Install `copilot` CLI to run crash-isolated SDK sessions."
                    .to_string()
            },
        };
    }

    if copilot_bin.is_some() {
        CopilotAuthStatus {
            cli_found: true,
            cli_path,
            authenticated: false,
            login: None,
            status_message:
                "Copilot CLI detected, but no active GitHub sign-in found. Trigger OAuth sign-in below."
                    .to_string(),
        }
    } else {
        CopilotAuthStatus {
            cli_found: false,
            cli_path: None,
            authenticated: false,
            login: None,
            status_message:
                "Copilot CLI not found on PATH. Install GitHub Copilot CLI or switch to BYOK."
                    .to_string(),
        }
    }
}

fn extract_gh_login(output: &str) -> Option<String> {
    for line in output.lines() {
        if let Some(idx) = line.find("account ") {
            let rest = &line[idx + "account ".len()..];
            let token = rest
                .split(|c: char| c.is_whitespace() || c == '(' || c == ')')
                .next()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            if let Some(user) = token {
                return Some(user.to_string());
            }
        }
    }
    None
}

/// Triggers an interactive GitHub Copilot / GitHub CLI OAuth sign-in flow when
/// the user isn't already authenticated.
pub fn trigger_copilot_oauth(store: &dyn SecretStore) -> CopilotOAuthResult {
    let status = probe_copilot_auth_status(store);
    if status.authenticated {
        return CopilotOAuthResult {
            started: false,
            authenticated: true,
            login: status.login,
            message: status.status_message,
            command_hint: None,
        };
    }

    if let Some(copilot) = find_binary_on_path("copilot") {
        let spawn_result = Command::new(&copilot)
            .args(["login", "--web-flow"])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
        return match spawn_result {
            Ok(_) => CopilotOAuthResult {
                started: true,
                authenticated: false,
                login: None,
                message: "Launched `copilot login --web-flow`. Complete OAuth sign-in in your browser, then click Re-check status.".to_string(),
                command_hint: Some("copilot login --web-flow".to_string()),
            },
            Err(err) => CopilotOAuthResult {
                started: false,
                authenticated: false,
                login: None,
                message: format!("Could not launch `copilot login --web-flow`: {err}"),
                command_hint: Some("copilot login --web-flow".to_string()),
            },
        };
    }

    if let Some(gh) = find_binary_on_path("gh") {
        let spawn_result = Command::new(&gh)
            .args(["auth", "login", "--web", "-h", "github.com"])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
        return match spawn_result {
            Ok(_) => CopilotOAuthResult {
                started: true,
                authenticated: false,
                login: None,
                message: "Launched `gh auth login --web` OAuth sign-in. Complete sign-in in your browser, then click Re-check status.".to_string(),
                command_hint: Some("gh auth login --web".to_string()),
            },
            Err(err) => CopilotOAuthResult {
                started: false,
                authenticated: false,
                login: None,
                message: format!("Could not launch `gh auth login --web`: {err}"),
                command_hint: Some("gh auth login --web".to_string()),
            },
        };
    }

    CopilotOAuthResult {
        started: false,
        authenticated: false,
        login: None,
        message: "Neither `copilot` nor `gh` CLI is installed on PATH. Install GitHub Copilot CLI or configure a BYOK provider below.".to_string(),
        command_hint: Some("npm i -g @github/copilot && copilot login".to_string()),
    }
}

pub fn build_provider_status_with_copilot(
    app_data_dir: &Path,
    store: &dyn SecretStore,
    copilot: CopilotAuthStatus,
) -> ProviderStatusResponse {
    let settings = load_provider_settings(app_data_dir);
    let account = settings.active_keychain_account().to_string();
    let has_stored_secret = store
        .get_secret(&account)
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    ProviderStatusResponse {
        settings,
        has_stored_secret,
        stored_secret_account: account,
        copilot,
        claude: probe_cli_agent_status(CliAgentKind::Claude, store),
        opencode: probe_cli_agent_status(CliAgentKind::Opencode, store),
        codex: probe_cli_agent_status(CliAgentKind::Codex, store),
    }
}

/// Applies the `debug-provider-state` flag so setup screens can be tested without
/// uninstalling or signing out of real tools.
pub fn simulate_provider_status(status: &mut ProviderStatusResponse, variant: &str) {
    let (cli_found, authenticated) = match variant {
        "none" => (false, false),
        "needs-sign-in" => (true, false),
        "ready" => (true, true),
        _ => return,
    };
    let note = "Simulated by the debug-provider-state flag.";
    status.settings = ProviderSettings::default();
    status.has_stored_secret = false;
    status.stored_secret_account = status.settings.active_keychain_account().to_string();
    status.copilot = CopilotAuthStatus {
        cli_found,
        cli_path: None,
        authenticated,
        login: authenticated.then(|| "simulated".to_string()),
        status_message: note.to_string(),
    };
    for (kind, cli) in [
        (CliAgentKind::Claude, &mut status.claude),
        (CliAgentKind::Opencode, &mut status.opencode),
        (CliAgentKind::Codex, &mut status.codex),
    ] {
        *cli = CliAgentStatus {
            status_message: note.to_string(),
            install_hint: kind.install_hint().to_string(),
            ..CliAgentStatus::default()
        };
    }
}

pub fn build_provider_status(
    app_data_dir: &Path,
    store: &dyn SecretStore,
) -> ProviderStatusResponse {
    let copilot = probe_copilot_auth_status(store);
    build_provider_status_with_copilot(app_data_dir, store, copilot)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static VAULT_TMP_ID: AtomicU64 = AtomicU64::new(0);

    fn temp_dir(prefix: &str) -> PathBuf {
        let id = VAULT_TMP_ID.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "atelier-vault-{prefix}-{}-{id}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn launches_npm_tools_and_folders_the_way_windows_expects() {
        assert_eq!(executable_names("npm", true), ["npm.exe", "npm.cmd", "npm"]);
        assert_eq!(executable_names("npm", false), ["npm"]);
        let strip = |raw: &str| without_verbatim_prefix(Path::new(raw));
        assert_eq!(strip(r"\\?\D:\work\app"), Path::new(r"D:\work\app"));
        assert_eq!(strip(r"\\?\UNC\host\share"), Path::new(r"\\?\UNC\host\share"));
        assert_eq!(strip("/Users/ada/app"), Path::new("/Users/ada/app"));
    }

    #[test]
    fn stores_retrieves_and_deletes_secrets_without_writing_secrets_to_disk() {
        let dir = temp_dir("secret-isolation");
        let store = MemorySecretStore::default();
        let secret_key = "sk-ant-super-secret-key-9999";

        let saved = save_provider_settings_and_secret(
            &dir,
            &store,
            &SaveProviderInput {
                auth_mode: AuthMode::Byok,
                byok_provider: ByokProviderKind::Anthropic,
                model: "claude-sonnet-4-5".to_string(),
                endpoint_url: None,
                api_key: Some(secret_key.to_string()),
            },
        )
        .expect("save provider settings");

        assert_eq!(saved.auth_mode, AuthMode::Byok);
        assert_eq!(saved.byok_provider, ByokProviderKind::Anthropic);

        // Secret MUST live only in the SecretStore, never in provider-config.json on disk.
        let on_disk = fs::read_to_string(dir.join(PROVIDER_CONFIG_FILENAME)).unwrap();
        assert!(!on_disk.contains(secret_key));
        assert!(!on_disk.contains("apiKey"));

        assert_eq!(
            store.get_secret("byok:anthropic").unwrap().as_deref(),
            Some(secret_key)
        );

        let status = build_provider_status(&dir, &store);
        assert!(status.has_stored_secret);
        assert_eq!(status.stored_secret_account, "byok:anthropic");

        // Deleting secret clears the store cleanly.
        delete_provider_secret(&store, "byok:anthropic").expect("delete secret");
        assert_eq!(store.get_secret("byok:anthropic").unwrap(), None);

        let status_after = build_provider_status(&dir, &store);
        assert!(!status_after.has_stored_secret);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_invalid_endpoint_urls_and_unknown_keychain_accounts() {
        let dir = temp_dir("validation");
        let store = MemorySecretStore::default();

        let err = save_provider_settings_and_secret(
            &dir,
            &store,
            &SaveProviderInput {
                auth_mode: AuthMode::Byok,
                byok_provider: ByokProviderKind::Ollama,
                model: "qwen2.5-coder:14b".to_string(),
                endpoint_url: Some("file:///etc/passwd".to_string()),
                api_key: None,
            },
        )
        .expect_err("non-http endpoint must be rejected");
        assert!(err.contains("http:// or https://"));

        let del_err = delete_provider_secret(&store, "arbitrary:account")
            .expect_err("unsupported account must be rejected");
        assert!(del_err.contains("Unsupported keychain account"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extracts_github_login_from_gh_auth_status_output() {
        let sample = "github.com\n  ✓ Logged in to github.com account rohan-dey (keyring)\n";
        assert_eq!(extract_gh_login(sample).as_deref(), Some("rohan-dey"));
    }

    #[test]
    fn saves_and_isolates_secrets_for_claude_opencode_and_codex_auth_modes() {
        let dir = temp_dir("cli-agents");
        let store = MemorySecretStore::default();

        for (mode, expected_account, model, key) in [
            (
                AuthMode::Claude,
                "cli:claude",
                "claude-sonnet-4-5",
                Some("sk-ant-cli-secret"),
            ),
            (AuthMode::Opencode, "cli:opencode", "opencode/big-pickle", None),
            (
                AuthMode::Codex,
                "cli:codex",
                "gpt-5.3-codex",
                Some("sk-openai-cli-secret"),
            ),
        ] {
            let saved = save_provider_settings_and_secret(
                &dir,
                &store,
                &SaveProviderInput {
                    auth_mode: mode,
                    byok_provider: ByokProviderKind::Anthropic,
                    model: model.to_string(),
                    endpoint_url: None,
                    api_key: key.map(ToString::to_string),
                },
            )
            .expect("save cli provider settings");

            assert_eq!(saved.auth_mode, mode);
            assert_eq!(saved.active_keychain_account(), expected_account);
            let on_disk = fs::read_to_string(dir.join(PROVIDER_CONFIG_FILENAME)).unwrap();
            if let Some(secret) = key {
                assert!(!on_disk.contains(secret));
                assert_eq!(store.get_secret(expected_account).unwrap().as_deref(), Some(secret));
            }
        }

        let _ = fs::remove_dir_all(&dir);
    }
}
