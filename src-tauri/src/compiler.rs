use async_trait::async_trait;
use copilot_sdk::handler::{PermissionHandler, PermissionResult};
use copilot_sdk::session::Session as CopilotSession;
use copilot_sdk::types::{
    McpServerConfig, McpStdioServerConfig, PermissionRequestData, PermissionRequestKind, RequestId,
    SessionId,
};
use copilot_sdk::{
    Client as CopilotClient, ClientMode, CreateSessionOptions, IndexMap, MessageOptions,
    SystemMessageConfig,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::watch;

use crate::books::{chapter_dir, set_chapter_status};
use crate::manifest_schema::{
    validate_blueprint_file, validate_chapter_artifacts, validate_course_artifacts, BookBlueprint,
    BookChapter, ChapterManifest, ChapterStatus, CourseFormat, CourseManifest, CourseRequest,
    LessonBlock,
};
use crate::mcp_proxy::{claude_mcp_args, codex_mcp_args, opencode_config, McpProxyLaunch};
use crate::vault::{
    find_binary_on_path, load_provider_settings, AuthMode, ByokProviderKind, CliAgentKind,
    ProviderSettings, SecretStore,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderModelOption {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListModelsRequest {
    pub auth_mode: AuthMode,
    pub byok_provider: ByokProviderKind,
    #[serde(default)]
    pub endpoint_url: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
}

const MUTATING_MCP_VERBS: &[&str] = &[
    "create",
    "update",
    "delete",
    "remove",
    "edit",
    "write",
    "post",
    "send",
    "push",
    "merge",
    "fork",
    "comment",
    "reply",
    "add",
    "set",
    "put",
    "patch",
    "assign",
    "close",
    "reopen",
    "transition",
    "publish",
    "approve",
    "reject",
    "submit",
    "upload",
    "cancel",
    "trigger",
    "dispatch",
    "archive",
    "unarchive",
    "label",
    "unlabel",
    "rename",
    "move",
    "copy",
    "drop",
    "truncate",
    "insert",
    "modify",
];

const READ_ONLY_MCP_PREFIXES: &[&str] = &[
    "get",
    "list",
    "search",
    "read",
    "fetch",
    "query",
    "resolve",
    "find",
    "inspect",
    "describe",
    "view",
    "show",
    "lookup",
    "whoami",
    "check",
    "stat",
    "diff",
    "log",
    "browse",
];

/// Returns `true` only if an MCP tool name is strictly read-only.
/// Fails closed: empty names, unknown verbs, or any mutating segment are denied.
pub fn is_read_only_mcp_tool(raw_tool_name: &str) -> bool {
    let trimmed = raw_tool_name.trim();
    if trimmed.is_empty() {
        return false;
    }

    // Strip server prefixes like `github:`, `mcp__github__`, `atlassian/`
    let bare = trimmed
        .rsplit([':', '/'])
        .next()
        .unwrap_or(trimmed);
    let bare = bare
        .rsplit("__")
        .next()
        .unwrap_or(bare);

    // Split snake_case, kebab-case, and camelCase into lowercase segments
    let mut normalized = String::with_capacity(bare.len() + 8);
    let mut prev_lower = false;
    for ch in bare.chars() {
        if ch.is_ascii_uppercase() && prev_lower {
            normalized.push('_');
        }
        normalized.push(ch.to_ascii_lowercase());
        prev_lower = ch.is_ascii_lowercase() || ch.is_ascii_digit();
    }

    let tokens: Vec<&str> = normalized
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect();

    if tokens.is_empty() {
        return false;
    }

    // Deny if any token is a mutating verb (e.g. `create_issue`, `issue_update`, `post_message`)
    if tokens
        .iter()
        .any(|tok| MUTATING_MCP_VERBS.contains(tok))
    {
        return false;
    }

    // Require a recognized read-only verb in the tool name (fail-closed on unknown verbs)
    tokens
        .iter()
        .any(|tok| READ_ONLY_MCP_PREFIXES.contains(tok))
}

fn extract_string_field<'a>(value: &'a serde_json::Value, keys: &[&str]) -> Option<&'a str> {
    for key in keys {
        if let Some(s) = value.get(*key).and_then(|v| v.as_str()) {
            if !s.trim().is_empty() {
                return Some(s);
            }
        }
    }
    None
}

fn is_mutating_shell_command(command: &str) -> bool {
    let lower = command.to_ascii_lowercase();
    let blocked_patterns = [
        "git push",
        "gh pr create",
        "gh pr merge",
        "gh issue create",
        "gh issue close",
        "gh issue comment",
        "curl -x post",
        "curl -x put",
        "curl -x delete",
        "curl -x patch",
        "curl --request post",
        "curl --request put",
        "curl --request delete",
        "curl --request patch",
    ];
    blocked_patterns.iter().any(|pat| lower.contains(pat))
}

/// Resolves `.` and `..` without touching disk, since the target may not exist yet.
fn normalize_lexically(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out
}

/// Evaluates whether a Copilot SDK permission request satisfies Atelier's
/// strictly read-only MCP & workspace-confined compilation policy.
pub fn evaluate_compiler_permission(
    data: &PermissionRequestData,
    allowed_write_root: &Path,
) -> Result<(), String> {
    let payload = serde_json::Value::from(data);

    match data.kind {
        Some(PermissionRequestKind::Mcp) => {
            let tool_name = extract_string_field(
                &payload,
                &["toolName", "tool_name", "mcpToolName", "name", "tool"],
            )
            .unwrap_or("");
            if is_read_only_mcp_tool(tool_name) {
                Ok(())
            } else {
                Err(format!(
                    "Atelier read-only guardrail blocked mutating or unrecognized MCP tool \"{tool_name}\". All MCP retrieval is strictly read-only."
                ))
            }
        }
        Some(PermissionRequestKind::Write) => {
            if let Some(raw_path) = extract_string_field(
                &payload,
                &["path", "filePath", "file_path", "targetPath"],
            ) {
                let candidate = Path::new(raw_path);
                let resolved = if candidate.is_absolute() {
                    candidate.to_path_buf()
                } else {
                    allowed_write_root.join(candidate)
                };
                if !normalize_lexically(&resolved).starts_with(allowed_write_root) {
                    return Err(format!(
                        "Atelier guardrail blocked write outside course directory: {raw_path}"
                    ));
                }
            }
            Ok(())
        }
        Some(PermissionRequestKind::Shell) => {
            if let Some(cmd) = extract_string_field(
                &payload,
                &["command", "fullCommandText", "cmd", "script"],
            ) {
                if is_mutating_shell_command(cmd) {
                    return Err(format!(
                        "Atelier read-only guardrail blocked mutating external shell command: {cmd}"
                    ));
                }
            }
            Ok(())
        }
        Some(PermissionRequestKind::Read)
        | Some(PermissionRequestKind::Url)
        | Some(PermissionRequestKind::CustomTool)
        | Some(PermissionRequestKind::Memory)
        | Some(PermissionRequestKind::Hook) => Ok(()),
        _ => {
            if let Some(tool_name) = extract_string_field(
                &payload,
                &["toolName", "tool_name", "mcpToolName"],
            ) {
                if !is_read_only_mcp_tool(tool_name) {
                    return Err(format!(
                        "Atelier read-only guardrail blocked MCP tool \"{tool_name}\"."
                    ));
                }
            }
            Ok(())
        }
    }
}

struct ReadOnlyMcpPermissionHandler {
    allowed_write_root: PathBuf,
}

#[async_trait]
impl PermissionHandler for ReadOnlyMcpPermissionHandler {
    async fn handle(
        &self,
        _session_id: SessionId,
        _request_id: RequestId,
        data: PermissionRequestData,
    ) -> PermissionResult {
        match evaluate_compiler_permission(&data, &self.allowed_write_root) {
            Ok(()) => PermissionResult::approve_once(),
            Err(reason) => PermissionResult::reject(Some(reason)),
        }
    }
}

pub const MAX_SELF_HEALING_ATTEMPTS: u8 = 3;

const REQUIRED_SKILL_NAMES: &[&str] = &[
    "compile-course",
    "learning-modes",
    "interactive-visuals",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CompilePhase {
    DiscoveringSources,
    ReconcilingStaleness,
    PlanningDAG,
    SynthesizingWidgets,
    ValidatingArtifacts,
    Completed,
}

impl CompilePhase {
    pub fn stage_slug(self) -> &'static str {
        match self {
            Self::DiscoveringSources => "discovering-sources",
            Self::ReconcilingStaleness => "reconciling-staleness",
            Self::PlanningDAG => "planning-dag",
            Self::SynthesizingWidgets => "synthesizing-widgets",
            Self::ValidatingArtifacts => "validating-artifacts",
            Self::Completed => "completed",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum CompileEvent {
    Started {
        slug: String,
        message: String,
        timestamp: String,
    },
    Progress {
        slug: String,
        phase: CompilePhase,
        stage: String,
        percent: u8,
        message: String,
        timestamp: String,
    },
    Log {
        slug: String,
        level: String,
        message: String,
        timestamp: String,
    },
    SelfHealingAttempt {
        slug: String,
        attempt: u8,
        #[serde(rename = "maxAttempts")]
        max_attempts: u8,
        diagnostics: Vec<String>,
        message: String,
        timestamp: String,
    },
    Cancelled {
        slug: String,
        message: String,
        timestamp: String,
    },
    Completed {
        slug: String,
        #[serde(rename = "manifestPath")]
        manifest_path: String,
        message: String,
        timestamp: String,
    },
    Failed {
        slug: String,
        error: String,
        timestamp: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeachBackChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeachBackTurnRequest {
    pub slug: String,
    pub node_id: String,
    pub node_title: String,
    pub persona: String,
    pub opening_challenge: String,
    pub edge_case_probes: Vec<String>,
    pub rubric_key_points: Vec<String>,
    #[serde(default)]
    pub history: Vec<TeachBackChatMessage>,
    pub user_message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeachBackTurnResponse {
    pub reply: String,
    pub covered_rubric_indices: Vec<usize>,
    pub provider_label: String,
    pub mastery_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeTutorCitation {
    pub id: String,
    pub source_type: String,
    pub title: String,
    pub timestamp: String,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conflict_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MentorCodeBuffer {
    pub label: String,
    pub runtime: String,
    pub code: String,
    #[serde(default)]
    pub modified: bool,
    #[serde(default)]
    pub passed_count: usize,
    #[serde(default)]
    pub total_count: usize,
    #[serde(default)]
    pub failed_assertions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MentorProjectContext {
    pub project_id: String,
    pub project_title: String,
    pub milestone_id: String,
    pub milestone_title: String,
    pub milestone_brief: String,
    #[serde(default)]
    pub acceptance_checks: Vec<String>,
    #[serde(default)]
    pub rubric: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_test_passed: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_test_output: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_audit_summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeTutorRequest {
    pub slug: String,
    pub node_id: String,
    pub node_title: String,
    pub prose_context: String,
    #[serde(default)]
    pub live_params: HashMap<String, f64>,
    #[serde(default)]
    pub citations: Vec<NodeTutorCitation>,
    #[serde(default)]
    pub history: Vec<TeachBackChatMessage>,
    pub question: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stance: Option<String>,
    #[serde(default)]
    pub code_buffers: Vec<MentorCodeBuffer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_milestone: Option<MentorProjectContext>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub learner_profile: Option<LearnerProfile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeTutorResponse {
    pub reply: String,
    pub cited_ids: Vec<String>,
    pub provider_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub generated_block: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub generated_block_error: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct BundledSkillSet {
    pub root_dir: Option<PathBuf>,
    pub skills: HashMap<String, String>,
}

impl BundledSkillSet {
    pub fn combined_prompt_context(&self) -> String {
        let mut out = String::new();
        for &name in REQUIRED_SKILL_NAMES {
            if let Some(content) = self.skills.get(name) {
                out.push_str(&format!("\n\n=== SKILL: {name} ===\n{content}"));
            }
        }
        out
    }
}

/// Loads offline bundled `.agents/skills` (`compile-course`, `learning-modes`,
/// `interactive-visuals`) from the first existing directory in `candidate_roots`.
pub fn load_bundled_skills(candidate_roots: &[PathBuf]) -> BundledSkillSet {
    for root in candidate_roots {
        if !root.is_dir() {
            continue;
        }
        let mut skills = HashMap::new();
        for &name in REQUIRED_SKILL_NAMES {
            let skill_path = root.join(name).join("SKILL.md");
            if let Ok(content) = fs::read_to_string(&skill_path) {
                skills.insert(name.to_string(), content);
            }
        }
        if !skills.is_empty() {
            return BundledSkillSet {
                root_dir: Some(root.clone()),
                skills,
            };
        }
    }
    BundledSkillSet::default()
}

pub fn now_timestamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

/// Thread-safe registry tracking active course compiles so `cancel_course_compile`
/// can terminate an in-flight compilation cleanly.
#[derive(Debug, Default, Clone)]
pub struct CompileCancelRegistry {
    active: Arc<Mutex<HashMap<String, watch::Sender<bool>>>>,
}

pub struct CompileCancelGuard {
    slug: String,
    active: Arc<Mutex<HashMap<String, watch::Sender<bool>>>>,
}

impl Drop for CompileCancelGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.active.lock() {
            guard.remove(&self.slug);
        }
    }
}

impl CompileCancelRegistry {
    pub fn register(&self, slug: &str) -> Result<(watch::Receiver<bool>, CompileCancelGuard), String> {
        let mut guard = self
            .active
            .lock()
            .map_err(|_| "Compiler registry lock poisoned".to_string())?;
        // Cancel any previous compile for the same slug before registering the new run.
        if let Some(prev) = guard.remove(slug) {
            let _ = prev.send(true);
        }
        let (tx, rx) = watch::channel(false);
        guard.insert(slug.to_string(), tx);
        Ok((
            rx,
            CompileCancelGuard {
                slug: slug.to_string(),
                active: Arc::clone(&self.active),
            },
        ))
    }

    pub fn has_active(&self) -> bool {
        self.active.lock().map(|guard| !guard.is_empty()).unwrap_or(true)
    }

    pub fn cancel(&self, slug: &str) -> bool {
        if let Ok(guard) = self.active.lock() {
            if let Some(tx) = guard.get(slug) {
                let _ = tx.send(true);
                return true;
            }
        }
        false
    }
}

#[derive(Debug, Clone)]
pub struct SessionLaunchOptions {
    pub working_dir: PathBuf,
    pub system_prompt: String,
    pub model: Option<String>,
}

/// Crash-isolated multi-turn agent session interface.
#[async_trait]
pub trait CompilerSession: Send {
    async fn send_turn(&mut self, prompt: &str) -> Result<String, String>;

    /// Sends a turn while streaming live tool/intent activity messages when supported.
    async fn send_turn_with_activity(
        &mut self,
        prompt: &str,
        _activity_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
    ) -> Result<String, String> {
        self.send_turn(prompt).await
    }

    async fn abort(&mut self);
    async fn shutdown(&mut self);
}

/// Pluggable AI compiler backend boundary supporting `copilot-sdk` (subprocess/stdio),
/// BYOK HTTP providers (Anthropic/OpenAI/Gemini/Ollama), and CLI fallbacks (`opencode`/`copilot`).
#[async_trait]
pub trait CompilerAgentBackend: Send + Sync {
    fn label(&self) -> String;
    async fn start_session(
        &self,
        opts: SessionLaunchOptions,
    ) -> Result<Box<dyn CompilerSession>, String>;
}

// ---------------------------------------------------------------------------
// 1. Crash-Isolated GitHub Copilot SDK Backend (Subprocess + Stdio JSON-RPC)
// ---------------------------------------------------------------------------

pub struct CopilotSdkBackend {
    cli_path: PathBuf,
    github_token: Option<String>,
    default_model: Option<String>,
    mcp: Option<McpProxyLaunch>,
}

impl CopilotSdkBackend {
    pub fn new(cli_path: PathBuf, github_token: Option<String>, default_model: Option<String>) -> Self {
        Self {
            cli_path,
            github_token,
            default_model,
            mcp: None,
        }
    }
}

fn copilot_mcp_servers(launch: &McpProxyLaunch) -> IndexMap<String, McpServerConfig> {
    launch
        .servers()
        .into_iter()
        .map(|server| {
            (
                server.name,
                McpServerConfig::Stdio(McpStdioServerConfig {
                    tools: Some(vec!["*".to_string()]),
                    command: server.command,
                    args: server.args,
                    ..Default::default()
                }),
            )
        })
        .collect()
}

struct CopilotSdkSession {
    child: Child,
    client: CopilotClient,
    session: CopilotSession,
}

fn format_copilot_activity_event(event_type: &str, data: &serde_json::Value) -> Option<String> {
    match event_type {
        "assistant.intent" => data
            .get("intent")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("Intent: {s}")),
        "tool.execution_start" => {
            let tool = data
                .get("toolName")
                .or_else(|| data.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("tool");
            let target = data
                .get("arguments")
                .and_then(|args| {
                    args.get("path")
                        .or_else(|| args.get("file_path"))
                        .or_else(|| args.get("query"))
                        .or_else(|| args.get("command"))
                })
                .and_then(|v| v.as_str())
                .map(|s| {
                    let short = s.rsplit('/').next().unwrap_or(s);
                    if short.len() > 64 {
                        format!("{}…", &short[..64])
                    } else {
                        short.to_string()
                    }
                });
            match target {
                Some(t) if !t.is_empty() => Some(format!("Running {tool} → {t}")),
                _ => Some(format!("Running {tool}…")),
            }
        }
        "tool.execution_complete" => {
            let tool = data
                .get("toolName")
                .or_else(|| data.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("tool");
            let ok = data
                .get("success")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            if ok {
                Some(format!("Finished {tool}"))
            } else {
                Some(format!("Tool {tool} reported an issue"))
            }
        }
        "session.error" => data
            .get("message")
            .and_then(|v| v.as_str())
            .map(|m| format!("Session error: {m}")),
        _ => None,
    }
}

#[async_trait]
impl CompilerSession for CopilotSdkSession {
    async fn send_turn(&mut self, prompt: &str) -> Result<String, String> {
        self.send_turn_with_activity(prompt, None).await
    }

    async fn send_turn_with_activity(
        &mut self,
        prompt: &str,
        activity_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
    ) -> Result<String, String> {
        let mut msg = MessageOptions::from(prompt);
        // Full course synthesis + multi-widget TSX authoring can legitimately take several minutes.
        msg.wait_timeout = Some(Duration::from_secs(900));

        let forward_task = activity_tx.map(|tx| {
            let mut sub = self.session.subscribe();
            tokio::spawn(async move {
                while let Ok(ev) = sub.recv().await {
                    if let Some(summary) = format_copilot_activity_event(&ev.event_type, &ev.data) {
                        if tx.send(summary).is_err() {
                            break;
                        }
                    }
                    if ev.event_type == "session.idle" {
                        break;
                    }
                }
            })
        });

        let wait_res = self.session.send_and_wait(msg).await;
        if let Some(handle) = forward_task {
            handle.abort();
        }

        let event = wait_res.map_err(|e| format!("Copilot SDK turn failed: {e}"))?;

        let content = event
            .and_then(|ev| {
                ev.data
                    .get("content")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string)
            })
            .unwrap_or_default();
        Ok(content)
    }

    async fn abort(&mut self) {
        let _ = self.session.abort().await;
        let _ = self.child.start_kill();
    }

    async fn shutdown(&mut self) {
        let _ = self.session.disconnect().await;
        let _ = self.client.stop().await;
        let _ = self.child.start_kill();
    }
}

/// Probes the installed `copilot` CLI via crash-isolated stdio JSON-RPC
/// (`copilot --server --stdio --no-auto-update`) and `Client::get_auth_status`.
pub async fn probe_copilot_sdk_auth(
    cli_path: &Path,
    github_token: Option<&str>,
) -> Option<(bool, Option<String>, Option<String>)> {
    let mut cmd = Command::new(cli_path);
    cmd.args(["--server", "--stdio", "--no-auto-update"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);

    if let Some(token) = github_token {
        if !token.trim().is_empty() {
            cmd.env("COPILOT_GITHUB_TOKEN", token.trim());
        }
    }

    let mut child = cmd.spawn().ok()?;
    let stdin = child.stdin.take()?;
    let stdout = child.stdout.take()?;
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));

    let client = CopilotClient::from_streams(ClientMode::CodingAgent, stdout, stdin, cwd).ok()?;

    let probe_fut = async {
        client.verify_protocol_version().await.ok()?;
        let status = client.get_auth_status().await.ok()?;
        Some((status.is_authenticated, status.login, status.status_message))
    };

    let result = tokio::time::timeout(Duration::from_secs(6), probe_fut)
        .await
        .ok()
        .flatten();

    let _ = client.stop().await;
    let _ = child.start_kill();
    result
}

/// Lists available conversation models from the crash-isolated `copilot` CLI
/// subprocess via `copilot_sdk::Client::list_models`.
pub async fn list_copilot_sdk_models(
    cli_path: &Path,
    github_token: Option<&str>,
) -> Result<Vec<ProviderModelOption>, String> {
    let mut cmd = Command::new(cli_path);
    cmd.args(["--server", "--stdio", "--no-auto-update"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);

    if let Some(token) = github_token {
        if !token.trim().is_empty() {
            cmd.env("COPILOT_GITHUB_TOKEN", token.trim());
        }
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn Copilot CLI subprocess: {e}"))?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed to attach stdin pipe to Copilot subprocess".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to attach stdout pipe to Copilot subprocess".to_string())?;
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));

    let client = CopilotClient::from_streams(ClientMode::CodingAgent, stdout, stdin, cwd)
        .map_err(|e| format!("Failed to connect Copilot SDK stdio transport: {e}"))?;

    let list_fut = async {
        client
            .verify_protocol_version()
            .await
            .map_err(|e| format!("Copilot SDK handshake failed: {e}"))?;
        let models = client
            .list_models()
            .await
            .map_err(|e| format!("Failed to fetch Copilot models: {e}"))?;
        Ok::<Vec<ProviderModelOption>, String>(
            models
                .into_iter()
                .map(|m| ProviderModelOption {
                    id: m.id,
                    name: m.name,
                    category: m.model_picker_category.map(|c| format!("{c:?}").to_lowercase()),
                })
                .collect(),
        )
    };

    let result = tokio::time::timeout(Duration::from_secs(12), list_fut)
        .await
        .map_err(|_| "Timed out fetching models from GitHub Copilot CLI".to_string())
        .and_then(|inner| inner);

    let _ = client.stop().await;
    let _ = child.start_kill();
    result
}

pub fn parse_byok_models_response(
    provider: ByokProviderKind,
    body: &serde_json::Value,
) -> Vec<ProviderModelOption> {
    let mut out = Vec::new();
    match provider {
        ByokProviderKind::Anthropic => {
            if let Some(items) = body.get("data").and_then(|v| v.as_array()) {
                for item in items {
                    if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                        let name = item
                            .get("display_name")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or(id);
                        out.push(ProviderModelOption {
                            id: id.to_string(),
                            name: name.to_string(),
                            category: None,
                        });
                    }
                }
            }
        }
        ByokProviderKind::Openai | ByokProviderKind::Gemini => {
            if let Some(items) = body.get("data").and_then(|v| v.as_array()) {
                for item in items {
                    if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                        let clean_id = id.strip_prefix("models/").unwrap_or(id);
                        let name = item
                            .get("display_name")
                            .or_else(|| item.get("name"))
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or(clean_id);
                        out.push(ProviderModelOption {
                            id: clean_id.to_string(),
                            name: name.to_string(),
                            category: None,
                        });
                    }
                }
            }
        }
        ByokProviderKind::Ollama => {
            if let Some(items) = body.get("models").and_then(|v| v.as_array()) {
                for item in items {
                    if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                        out.push(ProviderModelOption {
                            id: name.to_string(),
                            name: name.to_string(),
                            category: Some("local".to_string()),
                        });
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out.dedup_by(|a, b| a.id == b.id);
    out
}

/// Parses line-oriented `provider/model` output from `opencode models`.
pub fn parse_opencode_models_output(raw: &str) -> Vec<ProviderModelOption> {
    let mut out = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.contains(' ') {
            continue;
        }
        let category = trimmed
            .split_once('/')
            .map(|(provider, _)| provider.to_string());
        out.push(ProviderModelOption {
            id: trimmed.to_string(),
            name: trimmed.to_string(),
            category,
        });
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out.dedup_by(|a, b| a.id == b.id);
    out
}

pub fn curated_cli_models(kind: CliAgentKind) -> Vec<ProviderModelOption> {
    match kind {
        CliAgentKind::Claude => vec![
            ProviderModelOption {
                id: "claude-sonnet-4-5".to_string(),
                name: "Claude Sonnet 4.5".to_string(),
                category: Some("claude".to_string()),
            },
            ProviderModelOption {
                id: "claude-opus-4-6".to_string(),
                name: "Claude Opus 4.6".to_string(),
                category: Some("claude".to_string()),
            },
            ProviderModelOption {
                id: "claude-haiku-4-5".to_string(),
                name: "Claude Haiku 4.5".to_string(),
                category: Some("claude".to_string()),
            },
            ProviderModelOption {
                id: "sonnet".to_string(),
                name: "sonnet (Claude Code alias)".to_string(),
                category: Some("alias".to_string()),
            },
            ProviderModelOption {
                id: "opus".to_string(),
                name: "opus (Claude Code alias)".to_string(),
                category: Some("alias".to_string()),
            },
            ProviderModelOption {
                id: "haiku".to_string(),
                name: "haiku (Claude Code alias)".to_string(),
                category: Some("alias".to_string()),
            },
        ],
        CliAgentKind::Opencode => Vec::new(),
        CliAgentKind::Codex => vec![
            ProviderModelOption {
                id: "gpt-5.3-codex".to_string(),
                name: "GPT-5.3 Codex".to_string(),
                category: Some("codex".to_string()),
            },
            ProviderModelOption {
                id: "gpt-5.4".to_string(),
                name: "GPT-5.4".to_string(),
                category: Some("codex".to_string()),
            },
            ProviderModelOption {
                id: "gpt-5.2-codex".to_string(),
                name: "GPT-5.2 Codex".to_string(),
                category: Some("codex".to_string()),
            },
            ProviderModelOption {
                id: "o4-mini".to_string(),
                name: "o4-mini".to_string(),
                category: Some("reasoning".to_string()),
            },
            ProviderModelOption {
                id: "o3".to_string(),
                name: "o3".to_string(),
                category: Some("reasoning".to_string()),
            },
            ProviderModelOption {
                id: "gpt-4.1".to_string(),
                name: "GPT-4.1".to_string(),
                category: Some("general".to_string()),
            },
        ],
    }
}

async fn list_opencode_cli_models(cli_path: &Path) -> Result<Vec<ProviderModelOption>, String> {
    let fut = async {
        let output = Command::new(cli_path)
            .arg("models")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .output()
            .await
            .map_err(|e| format!("Failed to invoke `opencode models`: {e}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "`opencode models` exited with {}: {}",
                output.status,
                stderr.trim()
            ));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        Ok(parse_opencode_models_output(&stdout))
    };

    tokio::time::timeout(Duration::from_secs(12), fut)
        .await
        .map_err(|_| "Timed out fetching models from OpenCode CLI (`opencode models`).".to_string())
        .and_then(|inner| inner)
}

/// Fetches available models for GitHub Copilot, local agent CLIs (Claude Code,
/// OpenCode, Codex), or BYOK HTTP providers.
pub async fn list_available_models(
    req: &ListModelsRequest,
    store: &dyn SecretStore,
) -> Result<Vec<ProviderModelOption>, String> {
    match req.auth_mode {
        AuthMode::GithubCopilot => {
            let copilot_bin = find_binary_on_path("copilot").ok_or_else(|| {
                "Copilot CLI (`copilot`) not found on PATH. Install it or choose another provider."
                    .to_string()
            })?;
            let token = req
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .or_else(|| store.get_secret("github-copilot:oauth").ok().flatten());
            list_copilot_sdk_models(&copilot_bin, token.as_deref()).await
        }
        AuthMode::Claude => {
            let api_key = req
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .or_else(|| {
                    store
                        .get_secret(CliAgentKind::Claude.keychain_account())
                        .ok()
                        .flatten()
                })
                .or_else(|| std::env::var("ANTHROPIC_API_KEY").ok())
                .filter(|s| !s.trim().is_empty());

            let mut out = curated_cli_models(CliAgentKind::Claude);
            if let Some(key) = api_key {
                if let Ok(http) = reqwest::Client::builder()
                    .timeout(Duration::from_secs(10))
                    .build()
                {
                    if let Ok(res) = http
                        .get("https://api.anthropic.com/v1/models")
                        .header("x-api-key", key.trim())
                        .header("anthropic-version", "2023-06-01")
                        .send()
                        .await
                    {
                        if res.status().is_success() {
                            if let Ok(body) = res.json::<serde_json::Value>().await {
                                for m in parse_byok_models_response(ByokProviderKind::Anthropic, &body) {
                                    if !out.iter().any(|existing| existing.id == m.id) {
                                        out.push(m);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            Ok(out)
        }
        AuthMode::Opencode => {
            let opencode_bin = find_binary_on_path("opencode").ok_or_else(|| {
                "OpenCode CLI (`opencode`) not found on PATH. Install it with `npm i -g opencode-ai`."
                    .to_string()
            })?;
            list_opencode_cli_models(&opencode_bin).await
        }
        AuthMode::Codex => {
            let api_key = req
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .or_else(|| {
                    store
                        .get_secret(CliAgentKind::Codex.keychain_account())
                        .ok()
                        .flatten()
                })
                .or_else(|| std::env::var("OPENAI_API_KEY").ok())
                .filter(|s| !s.trim().is_empty());

            let mut out = curated_cli_models(CliAgentKind::Codex);
            if let Some(key) = api_key {
                if let Ok(http) = reqwest::Client::builder()
                    .timeout(Duration::from_secs(10))
                    .build()
                {
                    if let Ok(res) = http
                        .get("https://api.openai.com/v1/models")
                        .bearer_auth(key.trim())
                        .send()
                        .await
                    {
                        if res.status().is_success() {
                            if let Ok(body) = res.json::<serde_json::Value>().await {
                                for m in parse_byok_models_response(ByokProviderKind::Openai, &body) {
                                    let id_lower = m.id.to_ascii_lowercase();
                                    let relevant = id_lower.contains("codex")
                                        || id_lower.starts_with("gpt-5")
                                        || id_lower.starts_with("gpt-4.1")
                                        || id_lower.starts_with("o3")
                                        || id_lower.starts_with("o4");
                                    if relevant && !out.iter().any(|existing| existing.id == m.id) {
                                        out.push(m);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            Ok(out)
        }
        AuthMode::Byok => {
            let provider = req.byok_provider;
            let endpoint = req
                .endpoint_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or_else(|| provider.default_endpoint())
                .ok_or_else(|| {
                    format!("No endpoint URL configured for {}", provider.display_name())
                })?
                .trim_end_matches('/')
                .to_string();

            if !(endpoint.starts_with("http://") || endpoint.starts_with("https://")) {
                return Err(format!(
                    "Endpoint URL must start with http:// or https:// (got \"{endpoint}\")"
                ));
            }

            let api_key = req
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .or_else(|| store.get_secret(provider.keychain_account()).ok().flatten());

            if provider.requires_api_key()
                && api_key.as_deref().map(str::trim).unwrap_or("").is_empty()
            {
                return Err(format!(
                    "Enter or store an API key for {} before fetching models.",
                    provider.display_name()
                ));
            }

            let http = reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()
                .map_err(|e| format!("Failed to construct HTTP client: {e}"))?;

            let res = match provider {
                ByokProviderKind::Anthropic => {
                    let key = api_key.as_deref().unwrap_or("");
                    http.get(format!("{endpoint}/v1/models"))
                        .header("x-api-key", key)
                        .header("anthropic-version", "2023-06-01")
                        .send()
                        .await
                        .map_err(|e| format!("Failed to reach Anthropic models API: {e}"))?
                }
                ByokProviderKind::Openai | ByokProviderKind::Gemini => {
                    let key = api_key.as_deref().unwrap_or("");
                    http.get(format!("{endpoint}/models"))
                        .bearer_auth(key)
                        .send()
                        .await
                        .map_err(|e| {
                            format!(
                                "Failed to reach {} models API: {e}",
                                provider.display_name()
                            )
                        })?
                }
                ByokProviderKind::Ollama => {
                    let mut builder = http.get(format!("{endpoint}/api/tags"));
                    if let Some(ref key) = api_key {
                        if !key.trim().is_empty() {
                            builder = builder.bearer_auth(key.trim());
                        }
                    }
                    builder
                        .send()
                        .await
                        .map_err(|e| format!("Failed to reach Local Ollama ({endpoint}): {e}"))?
                }
            };

            let status = res.status();
            let body: serde_json::Value = res
                .json()
                .await
                .map_err(|e| format!("Failed to parse models JSON response: {e}"))?;
            if !status.is_success() {
                return Err(format!(
                    "{} models API returned HTTP {status}: {body}",
                    provider.display_name()
                ));
            }

            Ok(parse_byok_models_response(provider, &body))
        }
    }
}

#[async_trait]
impl CompilerAgentBackend for CopilotSdkBackend {
    fn label(&self) -> String {
        match &self.default_model {
            Some(m) if !m.trim().is_empty() => format!("GitHub Copilot SDK · {m}"),
            _ => "GitHub Copilot SDK (stdio subprocess)".to_string(),
        }
    }

    async fn start_session(
        &self,
        opts: SessionLaunchOptions,
    ) -> Result<Box<dyn CompilerSession>, String> {
        let mut cmd = Command::new(&self.cli_path);
        cmd.args(["--server", "--stdio", "--no-auto-update"])
            .current_dir(&opts.working_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);

        if let Some(ref token) = self.github_token {
            cmd.env("COPILOT_GITHUB_TOKEN", token);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn isolated Copilot CLI subprocess: {e}"))?;

        let child_stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Failed to attach stdin pipe to Copilot subprocess".to_string())?;
        let child_stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to attach stdout pipe to Copilot subprocess".to_string())?;

        let client = CopilotClient::from_streams(
            ClientMode::CodingAgent,
            child_stdout,
            child_stdin,
            opts.working_dir.clone(),
        )
        .map_err(|e| format!("Failed to initialize Copilot SDK stdio transport: {e}"))?;

        client
            .verify_protocol_version()
            .await
            .map_err(|e| format!("Copilot SDK handshake failed: {e}"))?;

        let permission_handler = Arc::new(ReadOnlyMcpPermissionHandler {
            allowed_write_root: opts.working_dir.clone(),
        });
        let mut session_opts = CreateSessionOptions::default()
            .with_permissions(|group| group.with_on_request(permission_handler));
        session_opts.working_directory = Some(opts.working_dir);
        session_opts.model = opts.model.or_else(|| self.default_model.clone());
        session_opts.system_message = Some(
            SystemMessageConfig::new()
                .with_mode("append")
                .with_content(opts.system_prompt),
        );
        if let Some(launch) = &self.mcp {
            let servers = copilot_mcp_servers(launch);
            session_opts = session_opts.with_mcp(|group| group.with_servers(servers));
        }

        let session = client
            .create_session(session_opts)
            .await
            .map_err(|e| format!("Failed to create Copilot SDK session: {e}"))?;

        Ok(Box::new(CopilotSdkSession {
            child,
            client,
            session,
        }))
    }
}

// ---------------------------------------------------------------------------
// 2. Crash-Isolated Local Agent CLI Backend (`claude`, `opencode`, `codex`)
// ---------------------------------------------------------------------------

/// Builds the non-interactive subprocess CLI arguments and whether the prompt
/// should be piped over `stdin` instead of passed as a positional argument.
pub fn build_cli_agent_command_args(
    kind: CliAgentKind,
    model: Option<&str>,
    prompt: &str,
) -> (Vec<String>, bool) {
    let model = model.map(str::trim).filter(|m| !m.is_empty());
    match kind {
        CliAgentKind::Claude => {
            let mut args = vec![
                "-p".to_string(),
                "--output-format".to_string(),
                "text".to_string(),
                "--permission-mode".to_string(),
                "bypassPermissions".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            (args, true)
        }
        CliAgentKind::Opencode => {
            let mut args = vec![
                "run".to_string(),
                "--auto".to_string(),
                "--archived".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push(prompt.to_string());
            (args, false)
        }
        CliAgentKind::Codex => {
            let mut args = vec![
                "exec".to_string(),
                "--full-auto".to_string(),
                "--color".to_string(),
                "never".to_string(),
                "--skip-git-repo-check".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push("-".to_string());
            (args, true)
        }
    }
}

pub struct AgentCliBackend {
    kind: CliAgentKind,
    binary_path: PathBuf,
    default_model: Option<String>,
    api_key: Option<String>,
    mcp: McpAccess,
}

/// What a CLI agent may reach over MCP.
#[derive(Debug, Clone, Default)]
pub enum McpAccess {
    /// Leave the agent's own configuration alone.
    #[default]
    Unmanaged,
    /// Only Atelier's proxied servers, or none when the user has not added any.
    ProxyOnly(Option<McpProxyLaunch>),
}

/// OpenCode has no launch argument for MCP servers, so the course folder holds a project
/// config while the session is open. It contains no secrets.
struct OpencodeConfigFile(PathBuf);

impl OpencodeConfigFile {
    fn write(working_dir: &Path, launch: Option<&McpProxyLaunch>) -> Result<Self, String> {
        let path = working_dir.join("opencode.json");
        fs::create_dir_all(working_dir)
            .and_then(|()| fs::write(&path, opencode_config(launch).to_string()))
            .map_err(|e| format!("Failed to write the OpenCode session config: {e}"))?;
        Ok(Self(path))
    }
}

impl Drop for OpencodeConfigFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

impl AgentCliBackend {
    pub fn new(
        kind: CliAgentKind,
        binary_path: PathBuf,
        default_model: Option<String>,
        api_key: Option<String>,
    ) -> Self {
        Self {
            kind,
            binary_path,
            default_model,
            api_key,
            mcp: McpAccess::default(),
        }
    }
}

struct AgentCliSession {
    mcp: McpAccess,
    _opencode_config: Option<OpencodeConfigFile>,
    kind: CliAgentKind,
    binary_path: PathBuf,
    working_dir: PathBuf,
    system_prompt: String,
    model: Option<String>,
    api_key: Option<String>,
    history: Vec<(String, String)>,
}

#[async_trait]
impl CompilerSession for AgentCliSession {
    async fn send_turn(&mut self, prompt: &str) -> Result<String, String> {
        self.send_turn_with_activity(prompt, None).await
    }

    async fn send_turn_with_activity(
        &mut self,
        prompt: &str,
        activity_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
    ) -> Result<String, String> {
        let mut combined_prompt = format!("{}\n\n", self.system_prompt);
        for (user_msg, assistant_msg) in &self.history {
            combined_prompt.push_str(&format!(
                "Previous request:\n{user_msg}\n\nPrevious response:\n{assistant_msg}\n\n"
            ));
        }
        combined_prompt.push_str(prompt);

        let (mut args, use_stdin) =
            build_cli_agent_command_args(self.kind, self.model.as_deref(), &combined_prompt);
        if let McpAccess::ProxyOnly(launch) = &self.mcp {
            // Codex reads the prompt from a trailing `-`, so options go before it.
            match self.kind {
                CliAgentKind::Claude => args.extend(claude_mcp_args(launch.as_ref())),
                CliAgentKind::Codex => {
                    let at = args.len() - 1;
                    args.splice(at..at, codex_mcp_args(launch.as_ref()));
                }
                CliAgentKind::Opencode => {}
            }
        }

        let mut cmd = Command::new(&self.binary_path);
        cmd.args(&args)
            .current_dir(&self.working_dir)
            .stdin(if use_stdin {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        if let (Some(env_name), Some(key)) = (self.kind.env_api_key_name(), self.api_key.as_deref())
        {
            if !key.trim().is_empty() {
                cmd.env(env_name, key.trim());
            }
        }

        if let Some(ref tx) = activity_tx {
            let _ = tx.send(format!(
                "Running {} CLI (`{}`)…",
                self.kind.display_name(),
                self.kind.binary_name()
            ));
        }

        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "Failed to spawn {} CLI subprocess (`{}`): {e}",
                self.kind.display_name(),
                self.kind.binary_name()
            )
        })?;

        if use_stdin {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(combined_prompt.as_bytes()).await;
                let _ = stdin.shutdown().await;
            }
        }

        let stderr_task = child.stderr.take().map(|stderr| {
            let tx = activity_tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr).lines();
                let mut collected = String::new();
                while let Ok(Some(line)) = reader.next_line().await {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        if collected.len() < 4096 {
                            if !collected.is_empty() {
                                collected.push('\n');
                            }
                            collected.push_str(trimmed);
                        }
                        if let Some(ref sender) = tx {
                            let short: String = trimmed.chars().take(120).collect();
                            let _ = sender.send(short);
                        }
                    }
                }
                collected
            })
        });

        let stdout_task = child.stdout.take().map(|stdout| {
            tokio::spawn(async move {
                let mut reader = BufReader::new(stdout).lines();
                let mut collected = String::new();
                while let Ok(Some(line)) = reader.next_line().await {
                    if !collected.is_empty() {
                        collected.push('\n');
                    }
                    collected.push_str(&line);
                }
                collected
            })
        });

        let status = tokio::time::timeout(Duration::from_secs(900), child.wait())
            .await
            .map_err(|_| {
                format!(
                    "{} CLI subprocess timed out after 900s",
                    self.kind.display_name()
                )
            })?
            .map_err(|e| format!("{} CLI wait error: {e}", self.kind.display_name()))?;

        let stderr_text = match stderr_task {
            Some(handle) => handle.await.unwrap_or_default(),
            None => String::new(),
        };
        let stdout_text = match stdout_task {
            Some(handle) => handle.await.unwrap_or_default(),
            None => String::new(),
        };

        if !status.success() {
            let detail = if !stderr_text.trim().is_empty() {
                stderr_text.trim().to_string()
            } else {
                stdout_text.trim().chars().take(400).collect()
            };
            return Err(format!(
                "{} CLI (`{}`) exited with {}: {}",
                self.kind.display_name(),
                self.kind.binary_name(),
                status,
                detail
            ));
        }

        self.history.push((prompt.to_string(), stdout_text.clone()));
        Ok(stdout_text)
    }

    async fn abort(&mut self) {}
    async fn shutdown(&mut self) {}
}

#[async_trait]
impl CompilerAgentBackend for AgentCliBackend {
    fn label(&self) -> String {
        match &self.default_model {
            Some(m) if !m.trim().is_empty() => format!("{} CLI · {m}", self.kind.display_name()),
            _ => format!("{} CLI (subprocess)", self.kind.display_name()),
        }
    }

    async fn start_session(
        &self,
        opts: SessionLaunchOptions,
    ) -> Result<Box<dyn CompilerSession>, String> {
        let opencode_config = match (&self.mcp, self.kind) {
            (McpAccess::ProxyOnly(launch), CliAgentKind::Opencode) => Some(
                OpencodeConfigFile::write(&opts.working_dir, launch.as_ref())?,
            ),
            _ => None,
        };
        Ok(Box::new(AgentCliSession {
            mcp: self.mcp.clone(),
            _opencode_config: opencode_config,
            kind: self.kind,
            binary_path: self.binary_path.clone(),
            working_dir: opts.working_dir,
            system_prompt: opts.system_prompt,
            model: opts.model.or_else(|| self.default_model.clone()),
            api_key: self.api_key.clone(),
            history: Vec::new(),
        }))
    }
}

// ---------------------------------------------------------------------------
// 3. Direct BYOK HTTP Backend (Anthropic, OpenAI, Gemini/Compatible, Ollama)
// ---------------------------------------------------------------------------

pub struct ByokHttpBackend {
    provider: ByokProviderKind,
    model: String,
    endpoint_url: String,
    api_key: Option<String>,
    http: reqwest::Client,
}

impl ByokHttpBackend {
    pub fn from_settings(
        settings: &ProviderSettings,
        store: &dyn SecretStore,
    ) -> Result<Self, String> {
        let provider = settings.byok_provider;
        let model = if settings.model.trim().is_empty() {
            provider.default_model().to_string()
        } else {
            settings.model.trim().to_string()
        };
        let endpoint_url = settings
            .endpoint_url
            .clone()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| provider.default_endpoint().map(ToString::to_string))
            .ok_or_else(|| format!("No endpoint URL configured for {}", provider.display_name()))?;

        let api_key = store.get_secret(provider.keychain_account())?;
        if provider.requires_api_key()
            && api_key.as_deref().map(str::trim).unwrap_or("").is_empty()
        {
            return Err(format!(
                "No API key stored in OS Keychain for {}. Open Settings -> AI Provider to configure one.",
                provider.display_name()
            ));
        }

        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|e| format!("Failed to construct HTTP client: {e}"))?;

        Ok(Self {
            provider,
            model,
            endpoint_url: endpoint_url.trim_end_matches('/').to_string(),
            api_key,
            http,
        })
    }
}

struct ByokHttpSession {
    provider: ByokProviderKind,
    model: String,
    endpoint_url: String,
    api_key: Option<String>,
    http: reqwest::Client,
    system_prompt: String,
    messages: Vec<serde_json::Value>,
}

#[async_trait]
impl CompilerSession for ByokHttpSession {
    async fn send_turn(&mut self, prompt: &str) -> Result<String, String> {
        self.messages.push(serde_json::json!({
            "role": "user",
            "content": prompt,
        }));

        let reply = match self.provider {
            ByokProviderKind::Anthropic => {
                let key = self
                    .api_key
                    .as_deref()
                    .ok_or_else(|| "Missing Anthropic API key in OS Keychain".to_string())?;
                let url = format!("{}/v1/messages", self.endpoint_url);
                let res = self
                    .http
                    .post(&url)
                    .header("x-api-key", key)
                    .header("anthropic-version", "2023-06-01")
                    .json(&serde_json::json!({
                        "model": self.model,
                        "max_tokens": 8192,
                        "system": self.system_prompt,
                        "messages": self.messages,
                    }))
                    .send()
                    .await
                    .map_err(|e| format!("Anthropic request failed: {e}"))?;

                let status = res.status();
                let body: serde_json::Value = res
                    .json()
                    .await
                    .map_err(|e| format!("Failed to parse Anthropic response JSON: {e}"))?;
                if !status.is_success() {
                    return Err(format!("Anthropic API returned HTTP {status}: {body}"));
                }
                body.get("content")
                    .and_then(|c| c.as_array())
                    .map(|blocks| {
                        blocks
                            .iter()
                            .filter_map(|b| b.get("text").and_then(|t| t.as_str()))
                            .collect::<Vec<_>>()
                            .join("\n")
                    })
                    .unwrap_or_default()
            }
            ByokProviderKind::Openai | ByokProviderKind::Gemini => {
                let key = self
                    .api_key
                    .as_deref()
                    .ok_or_else(|| {
                        format!(
                            "Missing {} API key in OS Keychain",
                            self.provider.display_name()
                        )
                    })?;
                let url = format!("{}/chat/completions", self.endpoint_url);
                let mut full_messages = Vec::with_capacity(self.messages.len() + 1);
                full_messages.push(serde_json::json!({
                    "role": "system",
                    "content": self.system_prompt,
                }));
                full_messages.extend(self.messages.iter().cloned());

                let res = self
                    .http
                    .post(&url)
                    .bearer_auth(key)
                    .json(&serde_json::json!({
                        "model": self.model,
                        "messages": full_messages,
                    }))
                    .send()
                    .await
                    .map_err(|e| format!("{} request failed: {e}", self.provider.display_name()))?;

                let status = res.status();
                let body: serde_json::Value = res
                    .json()
                    .await
                    .map_err(|e| format!("Failed to parse chat completion JSON: {e}"))?;
                if !status.is_success() {
                    return Err(format!(
                        "{} API returned HTTP {status}: {body}",
                        self.provider.display_name()
                    ));
                }
                body.get("choices")
                    .and_then(|c| c.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|choice| choice.get("message"))
                    .and_then(|m| m.get("content"))
                    .and_then(|t| t.as_str())
                    .unwrap_or("")
                    .to_string()
            }
            ByokProviderKind::Ollama => {
                let url = format!("{}/api/chat", self.endpoint_url);
                let mut full_messages = Vec::with_capacity(self.messages.len() + 1);
                full_messages.push(serde_json::json!({
                    "role": "system",
                    "content": self.system_prompt,
                }));
                full_messages.extend(self.messages.iter().cloned());

                let mut req = self.http.post(&url).json(&serde_json::json!({
                    "model": self.model,
                    "stream": false,
                    "messages": full_messages,
                }));
                if let Some(ref key) = self.api_key {
                    if !key.trim().is_empty() {
                        req = req.bearer_auth(key.trim());
                    }
                }
                let res = req
                    .send()
                    .await
                    .map_err(|e| format!("Local Ollama request failed ({url}): {e}"))?;

                let status = res.status();
                let body: serde_json::Value = res
                    .json()
                    .await
                    .map_err(|e| format!("Failed to parse Ollama response JSON: {e}"))?;
                if !status.is_success() {
                    return Err(format!("Ollama API returned HTTP {status}: {body}"));
                }
                body.get("message")
                    .and_then(|m| m.get("content"))
                    .and_then(|t| t.as_str())
                    .unwrap_or("")
                    .to_string()
            }
        };

        self.messages.push(serde_json::json!({
            "role": "assistant",
            "content": reply,
        }));
        Ok(reply)
    }

    async fn abort(&mut self) {}
    async fn shutdown(&mut self) {}
}

#[async_trait]
impl CompilerAgentBackend for ByokHttpBackend {
    fn label(&self) -> String {
        format!("{} · {}", self.provider.display_name(), self.model)
    }

    async fn start_session(
        &self,
        opts: SessionLaunchOptions,
    ) -> Result<Box<dyn CompilerSession>, String> {
        Ok(Box::new(ByokHttpSession {
            provider: self.provider,
            model: opts.model.unwrap_or_else(|| self.model.clone()),
            endpoint_url: self.endpoint_url.clone(),
            api_key: self.api_key.clone(),
            http: self.http.clone(),
            system_prompt: opts.system_prompt,
            messages: Vec::new(),
        }))
    }
}

/// MCP access for one compile, from the `mcp-sources` flag.
#[derive(Debug, Clone)]
pub struct McpPolicy {
    pub launch: Option<McpProxyLaunch>,
    /// Claude Code and Codex launch options have not been tested against the real tools.
    pub include_untested_agents: bool,
}

/// Resolves the active `CompilerAgentBackend` from saved provider settings and
/// the OS Keychain secret store. Chat features pass no MCP policy.
pub fn resolve_active_backend(
    app_data_dir: &Path,
    store: &dyn SecretStore,
    mcp: Option<&McpPolicy>,
) -> Result<(ProviderSettings, Box<dyn CompilerAgentBackend>), String> {
    let settings = load_provider_settings(app_data_dir);
    let optional_model = {
        let trimmed = settings.model.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    };

    match settings.auth_mode {
        AuthMode::GithubCopilot => {
            let token = store.get_secret("github-copilot:oauth")?;
            if let Some(copilot_path) = find_binary_on_path("copilot") {
                let mut backend = CopilotSdkBackend::new(copilot_path, token, optional_model);
                backend.mcp = mcp.and_then(|policy| policy.launch.clone());
                return Ok((settings, Box::new(backend)));
            }
            Err(
                "GitHub Copilot CLI (`copilot`) was not found on PATH. Install GitHub Copilot CLI or switch provider in Settings -> AI Provider."
                    .to_string(),
            )
        }
        AuthMode::Claude | AuthMode::Opencode | AuthMode::Codex => {
            let kind = match settings.auth_mode {
                AuthMode::Claude => CliAgentKind::Claude,
                AuthMode::Opencode => CliAgentKind::Opencode,
                AuthMode::Codex => CliAgentKind::Codex,
                _ => unreachable!(),
            };
            let bin = kind.binary_name();
            let cli_path = find_binary_on_path(bin).ok_or_else(|| {
                format!(
                    "{} CLI (`{bin}`) was not found on PATH. Install it (`{}`) or choose another provider in Settings -> AI Provider.",
                    kind.display_name(),
                    kind.install_hint()
                )
            })?;
            let api_key = store.get_secret(kind.keychain_account())?;
            let mut backend = AgentCliBackend::new(kind, cli_path, optional_model, api_key);
            if let Some(policy) = mcp {
                if kind == CliAgentKind::Opencode || policy.include_untested_agents {
                    backend.mcp = McpAccess::ProxyOnly(policy.launch.clone());
                }
            }
            Ok((settings, Box::new(backend)))
        }
        AuthMode::Byok => {
            let backend = ByokHttpBackend::from_settings(&settings, store)?;
            Ok((settings, Box::new(backend)))
        }
    }
}

// ---------------------------------------------------------------------------
// Artifact Materialization (for non-tool / HTTP JSON bundle replies)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct ReturnedArtifactBundle {
    #[serde(default)]
    manifest: Option<serde_json::Value>,
    #[serde(default)]
    book: Option<serde_json::Value>,
    #[serde(default)]
    widgets: HashMap<String, String>,
}

fn extract_json_candidate(raw: &str) -> Option<&str> {
    let trimmed = raw.trim();
    if trimmed.starts_with('{') && trimmed.ends_with('}') {
        return Some(trimmed);
    }
    // Look for a fenced ```json ... ``` block
    if let Some(start) = trimmed.find("```json") {
        let after = &trimmed[start + "```json".len()..];
        if let Some(end) = after.find("```") {
            return Some(after[..end].trim());
        }
    }
    // Fallback: outermost `{ ... }`
    let first = trimmed.find('{')?;
    let last = trimmed.rfind('}')?;
    if last > first {
        Some(&trimmed[first..=last])
    } else {
        None
    }
}

fn write_pretty_json(path: &Path, value: &serde_json::Value) -> Result<(), String> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create course directory: {e}"))?;
    }
    let pretty = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Failed to serialize {name}: {e}"))?;
    fs::write(path, format!("{pretty}\n")).map_err(|e| format!("Failed to write {name}: {e}"))
}

/// Writes `book.json` when the agent replied with `{ "book": ... }` instead of using file tools.
fn materialize_blueprint_from_response(course_dir: &Path, response: &str) -> Result<bool, String> {
    let Some(book) = extract_json_candidate(response)
        .and_then(|raw| serde_json::from_str::<ReturnedArtifactBundle>(raw).ok())
        .and_then(|bundle| bundle.book)
    else {
        return Ok(false);
    };
    write_pretty_json(&course_dir.join("book.json"), &book)?;
    Ok(true)
}

fn is_safe_widget_filename(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".tsx") else {
        return false;
    };
    let mut bytes = stem.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    first.is_ascii_alphabetic()
        && bytes.all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// If the agent reply contains a JSON artifact bundle `{ "manifest": ..., "widgets": { "Sim.tsx": "..." } }`,
/// writes `manifest.json` and confined `widgets/*.tsx` files into `course_dir`.
pub fn materialize_artifacts_from_response(
    course_dir: &Path,
    response: &str,
) -> Result<bool, String> {
    let Some(json_slice) = extract_json_candidate(response) else {
        return Ok(false);
    };
    let Ok(bundle) = serde_json::from_str::<ReturnedArtifactBundle>(json_slice) else {
        return Ok(false);
    };

    let mut wrote_any = false;
    if let Some(manifest_val) = bundle.manifest {
        write_pretty_json(&course_dir.join("manifest.json"), &manifest_val)?;
        wrote_any = true;
    }

    if !bundle.widgets.is_empty() {
        let widgets_dir = course_dir.join("widgets");
        fs::create_dir_all(&widgets_dir)
            .map_err(|e| format!("Failed to create widgets directory: {e}"))?;
        for (raw_name, tsx_source) in bundle.widgets {
            let filename = if raw_name.ends_with(".tsx") {
                raw_name
            } else {
                format!("{raw_name}.tsx")
            };
            if !is_safe_widget_filename(&filename) {
                return Err(format!("Unsafe widget filename in model output: {filename}"));
            }
            fs::write(widgets_dir.join(&filename), tsx_source)
                .map_err(|e| format!("Failed to write widgets/{filename}: {e}"))?;
            wrote_any = true;
        }
    }

    Ok(wrote_any)
}

// ---------------------------------------------------------------------------
// Prompts & Deterministic Self-Healing Orchestrator
// ---------------------------------------------------------------------------

const COURSE_REPLY_CONTRACT: &str = r#"{"manifest": <CourseManifest v1.0 JSON>, "widgets": {"<WidgetName>.tsx": "<TSX source>"}}"#;
const CHAPTER_REPLY_CONTRACT: &str = r#"{"manifest": <ChapterManifest v1.0 JSON>, "widgets": {"<WidgetName>.tsx": "<TSX source>"}}"#;
const BLUEPRINT_REPLY_CONTRACT: &str = r#"{"book": <BookBlueprint v1.0 JSON>}"#;

fn build_compiler_system_prompt(skills: &BundledSkillSet, reply_contract: &str) -> String {
    format!(
        "You are the Atelier Learn Curriculum Compiler running in a crash-isolated session.\n\
Follow the bundled Atelier Learn skills strictly. All MCP/source retrieval is strictly READ-ONLY.\n\
Every generated widget in widgets/<WidgetName>.tsx MUST import ONLY from \"react\", \"react/jsx-runtime\", or \"@atelier/ui-primitives\".\n\
Never use raw hex colors, decorative gradients, or unauthorized Node/remote imports.\n\
If file-writing tools are unavailable in your runtime, respond with a single JSON object:\n\
{reply_contract}.{skills_ctx}",
        skills_ctx = skills.combined_prompt_context()
    )
}

fn list_existing_widget_files(course_dir: &Path) -> Vec<String> {
    let widgets_dir = course_dir.join("widgets");
    let Ok(entries) = fs::read_dir(&widgets_dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.ends_with(".tsx") && e.path().is_file() {
                Some(name)
            } else {
                None
            }
        })
        .collect();
    names.sort();
    names
}

fn build_initial_compile_prompt(request: &CourseRequest, course_dir: &Path) -> String {
    let request_json = serde_json::to_string_pretty(request).unwrap_or_default();
    let existing_widgets = list_existing_widget_files(course_dir);
    let resume_note = if existing_widgets.is_empty() {
        String::new()
    } else {
        format!(
            "\n\nExisting widget file(s) already present in `widgets/`: {}.\n\
Inspect and reuse/refine these existing widgets instead of regenerating them from scratch, \
and ensure `manifest.json` references their exact component export names.",
            existing_widgets.join(", ")
        )
    };
    format!(
        "Compile an interactive, time-budgeted course into `{}` for the following CourseRequest:\n\n\
```json\n{request_json}\n```{resume_note}\n\n\
Execute all phases in order:\n\
1. Discover authoritative read-only sources matching `request.sources`.\n\
2. Reconcile staleness conflicts (mark older citations `superseded-by-newer` and add `tribal-override` with `conflictNote`).\n\
3. Plan a cycle-free ConceptNode DAG fitting strictly within `days * minutesPerDay`.\n\
4. Synthesize pedagogical blocks matching `modeWeights` and write every referenced `widgets/<WidgetComponent>.tsx` composing `@atelier/ui-primitives`.\n\
5. Write `manifest.json` (version \"1.0\") and all widget `.tsx` files.",
        course_dir.display()
    )
}

/// One gap the learner showed in an earlier chapter.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WeakSpot {
    pub lesson: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PriorChapterResult {
    pub chapter_id: String,
    pub title: String,
    pub mastery_percent: u8,
    pub weak_spots: Vec<WeakSpot>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub practice_focus: Vec<PracticeFocus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PracticeFocus {
    pub lesson: String,
    pub focus: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LearnerProfile {
    pub mastered_concepts: Vec<String>,
    pub misconceptions: Vec<String>,
    pub explanation_depth: String,
}

/// Study results injected into the next chapter's prompt.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LearnerContext {
    pub learner_profile: LearnerProfile,
    pub prior_chapters: Vec<PriorChapterResult>,
}

fn build_blueprint_prompt(request: &CourseRequest) -> String {
    let request_json = serde_json::to_string_pretty(request).unwrap_or_default();
    let budget = request.time_budget.days * request.time_budget.minutes_per_day;
    format!(
        r#"Draft the syllabus for an Interactive Book. Write only `book.json`. Do NOT write lessons, manifests, or widgets; each chapter is compiled later, after the learner edits this outline.

CourseRequest:
```json
{request_json}
```

`book.json` must have exactly this shape:
{{
  "version": "1.0",
  "compiledAt": "<ISO date>",
  "request": <the CourseRequest above, unchanged>,
  "chapters": [{{
    "id": "ch-01-<kebab-case>", "order": 1, "title": "", "summary": "",
    "estimatedMinutes": 0, "prerequisites": ["<earlier chapter id>"], "status": "planned",
    "lessonOutlines": [{{ "id": "<kebab-case>", "title": "", "objective": "", "estimatedMinutes": 0 }}],
    "plannedVisualizers": ["<one-line description of a simulation>"]
  }}],
  "projects": [{{
    "id": "proj-01-<kebab-case>", "title": "", "unlocksAfterChapterId": "<chapter id>",
    "estimatedMinutes": 0, "brief": "", "supportsLocalWorkspace": true,
    "milestones": [{{ "id": "<kebab-case>", "title": "", "brief": "", "acceptanceChecks": [""], "rubric": [""] }}]
  }}]
}}

Rules:
- Chapters plus projects must total at most {budget} minutes. Lesson minutes must fit within their chapter.
- Aim for one chapter per study week, 3-7 lessons per chapter, and 3-5 milestones per project.
- Order chapters so each builds on earlier ones. Prerequisites may only name earlier chapters.
- Check read-only sources matching `request.sources` only far enough to scope the syllabus."#
    )
}

const COMPACT_BLOCK_CONTRACT: &str = r#"Inline Schema & Widget Contract (do NOT scan the host repo to rediscover these):
- ConceptNode: { id, title, dayIndex (>=1), estimatedMinutes (>=5), prerequisites: string[], prunedByTimeBudget?: false, activeModes: ("real-world-practice"|"active-recall"|"deliberate-practice"|"explorable"|"teach-back"|"skip-what-you-know")[], position: { x, y }, blocks: LessonBlock[] }
- LessonBlock (discriminated by "kind", deny unknown fields):
  * prose: { kind, markdown, citationIds: string[] } (supports inline {{scrub:paramName}} tokens)
  * retrieval-gate: { kind, modeOrigin: "active-recall", timing: "pre-test"|"interleaved-check", prompt, options: [{ id, label, diagnosticFeedback }], correctOptionId }
  * interactive-widget: { kind, modeOrigin: "explorable"|"real-world-practice", widgetComponent, caption, initialParams: Record<string, number>, paramSpecs?: Record<string, { min, max, step?, unit?, label?, precision? }> }
  * fault-sandbox: { kind, modeOrigin: "deliberate-practice"|"real-world-practice", runtime: "typescript"|"python-pyodide"|"sql"|"json-payload", scenarioTitle, brokenCode, hintLadder: string[1..3], assertionsDescription, assertions?: FaultAssertionSpec[], referenceSolution? }
  * teach-back-challenge: { kind, modeOrigin: "teach-back", persona, openingChallenge, edgeCaseProbes: string[>=2], rubricKeyPoints: string[>=2] }
  * worked-example: { kind, modeOrigin?, title, language?, code?, steps: [{ title, explanation, highlightLines?: number[], annotations?: Record<string,string>, stateRows?: Record<string,string>[], callout? }] }
  * exercise-set: { kind, modeOrigin?, title, exercises: [{ id, title?, difficulty: "warmup"|"core"|"edge-case"|"interview-twist", runtime, prompt, starterCode, visibleTests: FaultAssertionSpec[>=1], hiddenTests?: FaultAssertionSpec[], complexityHint?, hintLadder: string[1..3], referenceSolution? }] }
  * design-drill: { kind, modeOrigin?, title, scenario, estimator?: { inputs: [{ id, label, default, min, max, step?, unit?, precision? }], formulas: [{ id, label, expression, unit?, precision?, minExpected?, maxExpected?, note? }] }, decisionCards?: [{ id, prompt, options: [{ id, label, tradeOffs, failureModes, latencyImpact, costImpact, recommended, rationale? }] }] }
- FaultAssertionSpec:
  * { id, label, kind: "json-field", path, op: "eq"|"neq"|"gt"|"gte"|"lt"|"lte"|"includes"|"matches"|"exists", expected?, failureMessage? }
  * { id, label, kind: "code-pattern", pattern, flags?, negate?, failureMessage? }
  * { id, label, kind: "ts-eval"|"py-eval", testCode, failureMessage? }
- Citations: { id, sourceType: "confluence"|"jira"|"slack"|"github"|"google-doc"|"web"|"paper", title, uri?, timestamp, status: "authoritative"|"superseded-by-newer"|"tribal-override", conflictNote? }
- CalibrationQuestion: { id, unlocksNodeId, question, options: string[], correctIndex }
- Widgets (`widgets/<WidgetComponent>.tsx`, `widgets/` already exists):
  * Named export `export function <WidgetComponent>({ params, setParam, resetParams, initialParams, caption }: { params: Record<string, number>; setParam: (k: string, v: number) => void; resetParams: () => void; initialParams: Record<string, number>; caption: string })`
  * Import ONLY from `"react"`, `"react/jsx-runtime"`, or `"@atelier/ui-primitives"` (`SimulationFrame`, `ParameterBar`, `ScrubbableNumber`, `CodeSnippet`, `InlineCode`, `InlineFormattedText`, `ProvenancePopover`, `SYNTAX_TOKEN_VAR`, `tokenizeCodeLines`, `renderSyntaxTokens`). Never hardcode hex colors."#;

fn build_chapter_prompt(
    book: &BookBlueprint,
    chapter: &BookChapter,
    learner: &LearnerContext,
    target_dir: &Path,
) -> String {
    let request_json = serde_json::to_string_pretty(&book.request).unwrap_or_default();
    let chapter_json = serde_json::to_string_pretty(chapter).unwrap_or_default();
    let learner_json = serde_json::to_string_pretty(learner).unwrap_or_default();
    let syllabus = book
        .chapters
        .iter()
        .map(|c| {
            let lessons: Vec<&str> = c.lesson_outlines.iter().map(|l| l.title.as_str()).collect();
            format!("{}. {} ({})", c.order, c.title, lessons.join("; "))
        })
        .collect::<Vec<_>>()
        .join("\n");
    let existing = list_existing_widget_files(target_dir);
    let resume_note = if existing.is_empty() {
        String::new()
    } else {
        format!(
            "\nExisting widget file(s) already in `widgets/`: {}. Reuse them without rewriting unless needed, inspect their exported names/params briefly, and focus on writing `manifest.json`.\n",
            existing.join(", ")
        )
    };
    let widget_budget = if chapter.planned_visualizers.is_empty() {
        "Author 2-3 focused widgets in `widgets/` (do not create a separate widget for every lesson).".to_string()
    } else {
        format!(
            "Author ONLY the {} widget(s) listed in `plannedVisualizers` (do not create extra widgets beyond those).",
            chapter.planned_visualizers.len()
        )
    };
    format!(
        r#"Compile Chapter {order} of an Interactive Book into `{dir}`. Write `manifest.json` and `widgets/*.tsx` there and nowhere else (`widgets/` already exists).
{resume_note}
Book request:
```json
{request_json}
```

Full syllabus, for continuity. Do not teach later chapters early:
{syllabus}

Chapter to compile:
```json
{chapter_json}
```

Learner results so far:
```json
{learner_json}
```

Adapt to the learner:
- Open with a short retrieval check on each `weakSpots` entry that this chapter builds on.
- Honor learner-selected `practiceFocus` where relevant: for "reinforce" add a scaffolded example; for "stretch" add a harder transfer problem. Neither is evidence of mastery.
- Confront every listed misconception directly where it becomes relevant.
- Do not re-teach `masteredConcepts`. Refer to them in one line and move on.
- Match `explanationDepth` in prose length and number of worked steps.

`manifest.json` must have exactly these top-level keys:
"version" ("1.0"), "compiledAt", "bookSlug" ("{slug}"), "chapterId" ("{chapter_id}"), "citations", "calibrationQuestions", "nodes".
There is no "request" or "capstone" key.

{COMPACT_BLOCK_CONTRACT}

Execution & Budget Rules (critical for fast completion):
- Do NOT search or inspect the host Atelier repository (`packages/schema`, `packages/ui-primitives`, etc.) — all schema & primitive contracts are inlined above.
- Do NOT run `pnpm check`, `verify-course`, or edit `book.json` — the Desktop compiler validates with strict `serde` + `oxc` and updates `book.json` automatically once you finish.
- {widget_budget} For other lessons, use native interactive blocks (`worked-example`, `exercise-set`, `design-drill`, `retrieval-gate`, `fault-sandbox`, `teach-back-challenge`).
- Create one unpruned node for every lesson outline, reusing its `id` exactly. Extra nodes are allowed only for remediation.
- Node ids must not contain "::". Node prerequisites may only name nodes in this chapter.
- `dayIndex` counts from 1 within this chapter. Active node minutes must total at most {minutes}.
- Discover read-only sources matching `request.sources` and `chapterSources` quickly (2-4 targeted queries max), reconcile stale citations, write widgets, then write `manifest.json`."#,
        order = chapter.order,
        dir = target_dir.display(),
        slug = book.request.slug,
        chapter_id = chapter.id,
        minutes = chapter.estimated_minutes,
    )
}

fn build_chapter_resume_prompt(
    book: &BookBlueprint,
    chapter: &BookChapter,
    learner: &LearnerContext,
    target_dir: &Path,
    existing_widgets: &[String],
) -> String {
    format!(
        "A previous compilation turn already wrote these widget file(s) into `{dir}/widgets/`: {widgets}.\n\
Do NOT regenerate those widgets from scratch. Inspect their exported component names and parameter keys quickly, \
add any still-missing planned widget only if required, and write the complete `{dir}/manifest.json` now.\n\n{base}",
        dir = target_dir.display(),
        widgets = existing_widgets.join(", "),
        base = build_chapter_prompt(book, chapter, learner, target_dir),
    )
}

const COURSE_REPAIR_NOTES: &str = r#"- `manifest.json` must strictly match CourseManifestSchema v1.0 with zero unknown fields, valid DAG prerequisites, valid citation IDs, and active minutes <= timeBudget.
- Every `widgets/<WidgetComponent>.tsx` must compile cleanly under `oxc` TSX and import ONLY from `react`, `react/jsx-runtime`, or `@atelier/ui-primitives`.
Write the repaired file(s) (or return the repaired JSON bundle `{"manifest": ..., "widgets": {...}}`)."#;

const CHAPTER_REPAIR_NOTES: &str = r#"- `manifest.json` must strictly match ChapterManifestSchema v1.0 with zero unknown fields, one unpruned node per planned lesson id, valid citation IDs, and active minutes within the chapter estimate.
- Every `widgets/<WidgetComponent>.tsx` must compile cleanly under `oxc` TSX and import ONLY from `react`, `react/jsx-runtime`, or `@atelier/ui-primitives`.
Write the repaired file(s) (or return the repaired JSON bundle `{"manifest": ..., "widgets": {...}}`)."#;

const BLUEPRINT_REPAIR_NOTES: &str = r#"- `book.json` must strictly match BookBlueprintSchema v1.0 with zero unknown fields, kebab-case ids, `order` numbered from 1, prerequisites that point only to earlier chapters, and total minutes <= timeBudget.
Write the repaired `book.json` (or return the repaired JSON bundle `{"book": ...}`)."#;

fn build_self_healing_prompt(attempt: u8, diagnostics: &[String], repair_notes: &str) -> String {
    let joined = diagnostics
        .iter()
        .enumerate()
        .map(|(i, d)| format!("{}. {d}", i + 1))
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        "Deterministic Rust validation (strict serde schema + oxc TSX compiler) failed on repair turn {attempt}/{MAX_SELF_HEALING_ATTEMPTS}.\n\
Fix ONLY the offending artifact(s) reported below:\n\n\
{joined}\n\n\
Remember:\n{repair_notes}"
    )
}

fn is_cancelled(cancel_rx: &watch::Receiver<bool>) -> bool {
    *cancel_rx.borrow()
}

type ArtifactValidator<'a, T> = Box<dyn Fn() -> Result<T, Vec<String>> + Send + Sync + 'a>;
type ResumePromptBuilder<'a> = Box<dyn Fn(&[String]) -> String + Send + Sync + 'a>;

fn is_turn_timeout_error(err: &str) -> bool {
    err.to_ascii_lowercase().contains("timed out")
}

/// Everything that differs between compiling a sprint, a book syllabus, and a chapter.
struct CompileJobSpec<'a, T> {
    slug: String,
    label: String,
    /// Session working directory, and the only root the agent may write to.
    working_dir: PathBuf,
    artifact_path: PathBuf,
    system_prompt: String,
    initial_prompt: String,
    /// Optional continuation prompt used if turn 1 times out after writing widgets to disk.
    resume_prompt: Option<ResumePromptBuilder<'a>>,
    planning_message: String,
    repair_notes: &'static str,
    materialize: fn(&Path, &str) -> Result<bool, String>,
    validate: ArtifactValidator<'a, T>,
    describe_success: fn(&T) -> (String, String),
}

/// Runs the crash-isolated sprint compiler and returns the validated manifest.
pub async fn run_course_compile_pipeline<F>(
    request: CourseRequest,
    course_dir: PathBuf,
    skills: BundledSkillSet,
    backend: &dyn CompilerAgentBackend,
    cancel_rx: watch::Receiver<bool>,
    emit: F,
) -> Result<CourseManifest, String>
where
    F: FnMut(CompileEvent),
{
    write_request_file(&course_dir, &request)?;
    fs::create_dir_all(course_dir.join("widgets"))
        .map_err(|e| format!("Failed to create widgets directory: {e}"))?;
    let resume_request = request.clone();
    let resume_dir = course_dir.clone();
    let spec = CompileJobSpec {
        slug: request.slug.clone(),
        label: format!("\"{}\"", request.topic),
        working_dir: course_dir.clone(),
        artifact_path: course_dir.join("manifest.json"),
        system_prompt: build_compiler_system_prompt(&skills, COURSE_REPLY_CONTRACT),
        initial_prompt: build_initial_compile_prompt(&request, &course_dir),
        resume_prompt: Some(Box::new(move |_| {
            build_initial_compile_prompt(&resume_request, &resume_dir)
        })),
        planning_message: format!(
            "Planning time-budgeted ConceptNode DAG ({}d x {}m).",
            request.time_budget.days, request.time_budget.minutes_per_day
        ),
        repair_notes: COURSE_REPAIR_NOTES,
        materialize: materialize_artifacts_from_response,
        validate: Box::new(|| validate_course_artifacts(&course_dir, &request.slug)),
        describe_success: |manifest: &CourseManifest| {
            (
                format!(
                    "Validated {} concept node(s) and all interactive widgets.",
                    manifest.nodes.len()
                ),
                "Course compiled and verified with zero schema or oxc errors.".to_string(),
            )
        },
    };
    run_compile_job(spec, &skills, backend, cancel_rx, emit).await
}

fn write_request_file(course_dir: &Path, request: &CourseRequest) -> Result<(), String> {
    let value = serde_json::to_value(request)
        .map_err(|e| format!("Failed to serialize CourseRequest: {e}"))?;
    write_pretty_json(&course_dir.join("request.json"), &value)
}

/// Drafts `book.json` (syllabus only, no lessons) for the learner to edit.
pub async fn run_blueprint_compile_pipeline<F>(
    request: CourseRequest,
    course_dir: PathBuf,
    skills: BundledSkillSet,
    backend: &dyn CompilerAgentBackend,
    cancel_rx: watch::Receiver<bool>,
    emit: F,
) -> Result<BookBlueprint, String>
where
    F: FnMut(CompileEvent),
{
    if request.format != CourseFormat::Book {
        return Err("Only requests with format \"book\" have a syllabus".to_string());
    }
    write_request_file(&course_dir, &request)?;
    let spec = CompileJobSpec {
        slug: request.slug.clone(),
        label: format!("the \"{}\" syllabus", request.topic),
        working_dir: course_dir.clone(),
        artifact_path: course_dir.join("book.json"),
        system_prompt: build_compiler_system_prompt(&skills, BLUEPRINT_REPLY_CONTRACT),
        initial_prompt: build_blueprint_prompt(&request),
        resume_prompt: None,
        planning_message: format!(
            "Planning chapters and projects ({}d x {}m).",
            request.time_budget.days, request.time_budget.minutes_per_day
        ),
        repair_notes: BLUEPRINT_REPAIR_NOTES,
        materialize: materialize_blueprint_from_response,
        validate: Box::new(|| validate_blueprint_file(&course_dir, &request.slug)),
        describe_success: |book: &BookBlueprint| {
            (
                format!(
                    "Validated {} chapter(s) and {} project(s).",
                    book.chapters.len(),
                    book.projects.len()
                ),
                "Syllabus drafted. Review it before compiling Chapter 1.".to_string(),
            )
        },
    };
    run_compile_job(spec, &skills, backend, cancel_rx, emit).await
}

/// Compiles one planned chapter into `chapters/<chapterId>/`, adapted to the learner.
pub async fn run_chapter_compile_pipeline<F>(
    slug: &str,
    chapter_id: &str,
    learner: &LearnerContext,
    course_dir: PathBuf,
    skills: BundledSkillSet,
    backend: &dyn CompilerAgentBackend,
    cancel_rx: watch::Receiver<bool>,
    emit: F,
) -> Result<ChapterManifest, String>
where
    F: FnMut(CompileEvent),
{
    let book = validate_blueprint_file(&course_dir, slug).map_err(|errors| errors.join("\n"))?;
    let chapter = book
        .chapters
        .iter()
        .find(|c| c.id == chapter_id)
        .cloned()
        .ok_or_else(|| format!("Chapter \"{chapter_id}\" is not in the syllabus"))?;

    let target_dir = chapter_dir(&course_dir, &chapter.id)?;
    fs::create_dir_all(target_dir.join("widgets"))
        .map_err(|e| format!("Failed to create chapter widgets directory: {e}"))?;
    set_chapter_status(&course_dir, slug, &chapter.id, ChapterStatus::Compiling)?;

    let resume_book = book.clone();
    let resume_chapter = chapter.clone();
    let resume_learner = learner.clone();
    let resume_dir = target_dir.clone();
    let spec = CompileJobSpec {
        slug: slug.to_string(),
        label: format!("Chapter {}: {}", chapter.order, chapter.title),
        working_dir: target_dir.clone(),
        artifact_path: target_dir.join("manifest.json"),
        system_prompt: build_compiler_system_prompt(&skills, CHAPTER_REPLY_CONTRACT),
        initial_prompt: build_chapter_prompt(&book, &chapter, learner, &target_dir),
        resume_prompt: Some(Box::new(move |widgets| {
            build_chapter_resume_prompt(
                &resume_book,
                &resume_chapter,
                &resume_learner,
                &resume_dir,
                widgets,
            )
        })),
        planning_message: format!(
            "Planning {} lesson(s) for Chapter {} ({}m).",
            chapter.lesson_outlines.len(),
            chapter.order,
            chapter.estimated_minutes
        ),
        repair_notes: CHAPTER_REPAIR_NOTES,
        materialize: materialize_artifacts_from_response,
        validate: Box::new(|| validate_chapter_artifacts(&course_dir, slug, &chapter)),
        describe_success: |manifest: &ChapterManifest| {
            (
                format!(
                    "Validated {} lesson(s) and all interactive widgets.",
                    manifest.nodes.len()
                ),
                "Chapter compiled and verified with zero schema or oxc errors.".to_string(),
            )
        },
    };

    // The reader reloads the book on `Completed`, so publish the status before that event.
    let mut emit = emit;
    let status_dir = course_dir.clone();
    let result = run_compile_job(spec, &skills, backend, cancel_rx, |event| {
        if matches!(event, CompileEvent::Completed { .. }) {
            let _ = set_chapter_status(&status_dir, slug, chapter_id, ChapterStatus::Ready);
        }
        emit(event);
    })
    .await;
    if result.is_err() {
        let _ = set_chapter_status(&course_dir, slug, chapter_id, ChapterStatus::Planned);
    }
    result
}

/// Shared session loop: typed progress phases plus up to 3 self-healing repair turns.
async fn run_compile_job<T, F>(
    spec: CompileJobSpec<'_, T>,
    skills: &BundledSkillSet,
    backend: &dyn CompilerAgentBackend,
    mut cancel_rx: watch::Receiver<bool>,
    mut emit: F,
) -> Result<T, String>
where
    F: FnMut(CompileEvent),
{
    let slug = spec.slug.clone();

    emit(CompileEvent::Started {
        slug: slug.clone(),
        message: format!(
            "Starting crash-isolated compile for {} via {}",
            spec.label,
            backend.label()
        ),
        timestamp: now_timestamp(),
    });

    emit(CompileEvent::Progress {
        slug: slug.clone(),
        phase: CompilePhase::DiscoveringSources,
        stage: CompilePhase::DiscoveringSources.stage_slug().to_string(),
        percent: 15,
        message: format!(
            "Discovering read-only sources (loaded {} offline skill(s)).",
            skills.skills.len()
        ),
        timestamp: now_timestamp(),
    });

    if is_cancelled(&cancel_rx) {
        emit(CompileEvent::Cancelled {
            slug,
            message: "Compilation cancelled by user.".to_string(),
            timestamp: now_timestamp(),
        });
        return Err("Compilation cancelled".to_string());
    }

    let mut session = backend
        .start_session(SessionLaunchOptions {
            working_dir: spec.working_dir.clone(),
            system_prompt: spec.system_prompt.clone(),
            model: None,
        })
        .await
        .map_err(|err| {
            emit(CompileEvent::Failed {
                slug: slug.clone(),
                error: err.clone(),
                timestamp: now_timestamp(),
            });
            err
        })?;

    let (activity_tx, mut activity_rx) = tokio::sync::mpsc::unbounded_channel::<String>();

    let mut reached_reconcile = false;
    let mut reached_plan = false;
    let mut reached_widgets = false;
    let mut current_percent: u8 = 20;

    let first_reply = {
        let mut turn_fut = std::pin::pin!(session.send_turn_with_activity(
            &spec.initial_prompt,
            Some(activity_tx),
        ));
        loop {
            tokio::select! {
                res = &mut turn_fut => break Some(res),
                maybe_msg = activity_rx.recv() => {
                    if let Some(activity) = maybe_msg {
                        let lower = activity.to_ascii_lowercase();
                        if !reached_reconcile && (lower.contains("reconcil") || lower.contains("search") || lower.contains("fetch") || lower.contains("context7")) {
                            reached_reconcile = true;
                            current_percent = current_percent.max(30);
                            emit(CompileEvent::Progress {
                                slug: slug.clone(),
                                phase: CompilePhase::ReconcilingStaleness,
                                stage: CompilePhase::ReconcilingStaleness.stage_slug().to_string(),
                                percent: current_percent,
                                message: "Reconciling source authority timestamps and staleness overrides.".to_string(),
                                timestamp: now_timestamp(),
                            });
                        }
                        if !reached_plan && (lower.contains("dag") || lower.contains("plan") || lower.contains("manifest")) {
                            if !reached_reconcile {
                                reached_reconcile = true;
                                emit(CompileEvent::Progress {
                                    slug: slug.clone(),
                                    phase: CompilePhase::ReconcilingStaleness,
                                    stage: CompilePhase::ReconcilingStaleness.stage_slug().to_string(),
                                    percent: 30,
                                    message: "Reconciling source authority timestamps and staleness overrides.".to_string(),
                                    timestamp: now_timestamp(),
                                });
                            }
                            reached_plan = true;
                            current_percent = current_percent.max(50);
                            emit(CompileEvent::Progress {
                                slug: slug.clone(),
                                phase: CompilePhase::PlanningDAG,
                                stage: CompilePhase::PlanningDAG.stage_slug().to_string(),
                                percent: current_percent,
                                message: spec.planning_message.clone(),
                                timestamp: now_timestamp(),
                            });
                        }
                        if lower.contains(".tsx") || lower.contains("widget") || lower.contains("manifest.json") {
                            if !reached_reconcile {
                                reached_reconcile = true;
                                emit(CompileEvent::Progress {
                                    slug: slug.clone(),
                                    phase: CompilePhase::ReconcilingStaleness,
                                    stage: CompilePhase::ReconcilingStaleness.stage_slug().to_string(),
                                    percent: 30,
                                    message: "Reconciling source authority timestamps and staleness overrides.".to_string(),
                                    timestamp: now_timestamp(),
                                });
                            }
                            if !reached_plan {
                                reached_plan = true;
                                emit(CompileEvent::Progress {
                                    slug: slug.clone(),
                                    phase: CompilePhase::PlanningDAG,
                                    stage: CompilePhase::PlanningDAG.stage_slug().to_string(),
                                    percent: 50,
                                    message: spec.planning_message.clone(),
                                    timestamp: now_timestamp(),
                                });
                            }
                            reached_widgets = true;
                            current_percent = (current_percent.max(60) + 4).min(82);
                            emit(CompileEvent::Progress {
                                slug: slug.clone(),
                                phase: CompilePhase::SynthesizingWidgets,
                                stage: CompilePhase::SynthesizingWidgets.stage_slug().to_string(),
                                percent: current_percent,
                                message: activity.clone(),
                                timestamp: now_timestamp(),
                            });
                        }
                        emit(CompileEvent::Log {
                            slug: slug.clone(),
                            level: "info".to_string(),
                            message: activity,
                            timestamp: now_timestamp(),
                        });
                    }
                }
                _ = cancel_rx.changed() => {
                    break None;
                }
            }
        }
    };

    let Some(first_reply) = first_reply else {
        session.abort().await;
        session.shutdown().await;
        emit(CompileEvent::Cancelled {
            slug,
            message: "Compilation cancelled while synthesizing course artifacts.".to_string(),
            timestamp: now_timestamp(),
        });
        return Err("Compilation cancelled".to_string());
    };

    // Ensure all intermediate typed phases are represented even for single-shot/BYOK backends.
    if !reached_reconcile {
        emit(CompileEvent::Progress {
            slug: slug.clone(),
            phase: CompilePhase::ReconcilingStaleness,
            stage: CompilePhase::ReconcilingStaleness.stage_slug().to_string(),
            percent: 30,
            message: "Reconciling source authority timestamps and staleness overrides.".to_string(),
            timestamp: now_timestamp(),
        });
    }
    if !reached_plan {
        emit(CompileEvent::Progress {
            slug: slug.clone(),
            phase: CompilePhase::PlanningDAG,
            stage: CompilePhase::PlanningDAG.stage_slug().to_string(),
            percent: 50,
            message: spec.planning_message.clone(),
            timestamp: now_timestamp(),
        });
    }
    if !reached_widgets {
        emit(CompileEvent::Progress {
            slug: slug.clone(),
            phase: CompilePhase::SynthesizingWidgets,
            stage: CompilePhase::SynthesizingWidgets.stage_slug().to_string(),
            percent: 70,
            message: "Synthesizing lesson blocks and interactive @atelier/ui-primitives TSX widgets."
                .to_string(),
            timestamp: now_timestamp(),
        });
    }

    match first_reply {
        Ok(reply) => {
            if let Err(err) = (spec.materialize)(&spec.working_dir, &reply) {
                emit(CompileEvent::Log {
                    slug: slug.clone(),
                    level: "warn".to_string(),
                    message: format!("Artifact materialization note: {err}"),
                    timestamp: now_timestamp(),
                });
            }
        }
        Err(err) => {
            // If turn 1 timed out after writing widgets to disk but before finishing
            // `manifest.json`, automatically continue in one fresh clean-context session
            // instead of failing and forcing a manual retry.
            let existing_widgets = list_existing_widget_files(&spec.working_dir);
            let can_resume = is_turn_timeout_error(&err)
                && !spec.artifact_path.exists()
                && !existing_widgets.is_empty()
                && spec.resume_prompt.is_some()
                && !is_cancelled(&cancel_rx);

            if !can_resume {
                session.shutdown().await;
                emit(CompileEvent::Failed {
                    slug: slug.clone(),
                    error: err.clone(),
                    timestamp: now_timestamp(),
                });
                return Err(err);
            }

            session.abort().await;
            session.shutdown().await;

            emit(CompileEvent::Progress {
                slug: slug.clone(),
                phase: CompilePhase::SynthesizingWidgets,
                stage: CompilePhase::SynthesizingWidgets.stage_slug().to_string(),
                percent: 82,
                message: format!(
                    "Initial turn timed out after writing {} widget(s); resuming in a fresh session to finish manifest.json.",
                    existing_widgets.len()
                ),
                timestamp: now_timestamp(),
            });

            session = backend
                .start_session(SessionLaunchOptions {
                    working_dir: spec.working_dir.clone(),
                    system_prompt: spec.system_prompt.clone(),
                    model: None,
                })
                .await
                .map_err(|start_err| {
                    emit(CompileEvent::Failed {
                        slug: slug.clone(),
                        error: start_err.clone(),
                        timestamp: now_timestamp(),
                    });
                    start_err
                })?;

            let resume_prompt = (spec.resume_prompt.as_ref().unwrap())(&existing_widgets);
            let (resume_tx, mut resume_rx) = tokio::sync::mpsc::unbounded_channel::<String>();
            let resume_reply = {
                let mut resume_fut = std::pin::pin!(session.send_turn_with_activity(
                    &resume_prompt,
                    Some(resume_tx),
                ));
                loop {
                    tokio::select! {
                        res = &mut resume_fut => break Some(res),
                        maybe_msg = resume_rx.recv() => {
                            if let Some(activity) = maybe_msg {
                                emit(CompileEvent::Log {
                                    slug: slug.clone(),
                                    level: "info".to_string(),
                                    message: format!("[resume] {activity}"),
                                    timestamp: now_timestamp(),
                                });
                            }
                        }
                        _ = cancel_rx.changed() => break None,
                    }
                }
            };

            let Some(resume_reply) = resume_reply else {
                session.abort().await;
                session.shutdown().await;
                emit(CompileEvent::Cancelled {
                    slug,
                    message: "Compilation cancelled while resuming manifest synthesis.".to_string(),
                    timestamp: now_timestamp(),
                });
                return Err("Compilation cancelled".to_string());
            };

            match resume_reply {
                Ok(reply) => {
                    if let Err(mat_err) = (spec.materialize)(&spec.working_dir, &reply) {
                        emit(CompileEvent::Log {
                            slug: slug.clone(),
                            level: "warn".to_string(),
                            message: format!("Artifact materialization note: {mat_err}"),
                            timestamp: now_timestamp(),
                        });
                    }
                }
                Err(resume_err) => {
                    session.shutdown().await;
                    emit(CompileEvent::Failed {
                        slug: slug.clone(),
                        error: resume_err.clone(),
                        timestamp: now_timestamp(),
                    });
                    return Err(resume_err);
                }
            }
        }
    }

    // Deterministic Rust self-healing loop (initial validation + up to 3 repair turns).
    let mut attempt: u8 = 0;
    loop {
        if is_cancelled(&cancel_rx) {
            session.abort().await;
            session.shutdown().await;
            emit(CompileEvent::Cancelled {
                slug,
                message: "Compilation cancelled during validation.".to_string(),
                timestamp: now_timestamp(),
            });
            return Err("Compilation cancelled".to_string());
        }

        emit(CompileEvent::Progress {
            slug: slug.clone(),
            phase: CompilePhase::ValidatingArtifacts,
            stage: CompilePhase::ValidatingArtifacts.stage_slug().to_string(),
            percent: 85u8.saturating_add(attempt.saturating_mul(4)).min(97),
            message: if attempt == 0 {
                "Validating artifact schema and compiling TSX widgets via oxc.".to_string()
            } else {
                format!("Re-validating repaired artifacts after self-healing turn {attempt}/{MAX_SELF_HEALING_ATTEMPTS}.")
            },
            timestamp: now_timestamp(),
        });

        match (spec.validate)() {
            Ok(artifact) => {
                session.shutdown().await;
                let (validated, completed) = (spec.describe_success)(&artifact);
                emit(CompileEvent::Progress {
                    slug: slug.clone(),
                    phase: CompilePhase::Completed,
                    stage: CompilePhase::Completed.stage_slug().to_string(),
                    percent: 100,
                    message: validated,
                    timestamp: now_timestamp(),
                });
                emit(CompileEvent::Completed {
                    slug,
                    manifest_path: spec.artifact_path.to_string_lossy().into_owned(),
                    message: completed,
                    timestamp: now_timestamp(),
                });
                return Ok(artifact);
            }
            Err(diagnostics) => {
                if attempt >= MAX_SELF_HEALING_ATTEMPTS {
                    session.shutdown().await;
                    let summary = format!(
                        "Course artifacts failed deterministic validation after {MAX_SELF_HEALING_ATTEMPTS} self-healing attempt(s):\n{}",
                        diagnostics.join("\n")
                    );
                    emit(CompileEvent::Failed {
                        slug,
                        error: summary.clone(),
                        timestamp: now_timestamp(),
                    });
                    return Err(summary);
                }

                attempt += 1;
                emit(CompileEvent::SelfHealingAttempt {
                    slug: slug.clone(),
                    attempt,
                    max_attempts: MAX_SELF_HEALING_ATTEMPTS,
                    diagnostics: diagnostics.clone(),
                    message: format!(
                        "Self-healing attempt {attempt}/{MAX_SELF_HEALING_ATTEMPTS}: sending {} diagnostic(s) back to agent.",
                        diagnostics.len()
                    ),
                    timestamp: now_timestamp(),
                });

                let repair_prompt = build_self_healing_prompt(attempt, &diagnostics, spec.repair_notes);
                let (heal_tx, mut heal_rx) = tokio::sync::mpsc::unbounded_channel::<String>();
                let repair_reply = {
                    let mut heal_fut = std::pin::pin!(session.send_turn_with_activity(
                        &repair_prompt,
                        Some(heal_tx),
                    ));
                    loop {
                        tokio::select! {
                            res = &mut heal_fut => break Some(res),
                            maybe_msg = heal_rx.recv() => {
                                if let Some(activity) = maybe_msg {
                                    emit(CompileEvent::Log {
                                        slug: slug.clone(),
                                        level: "info".to_string(),
                                        message: format!("[repair {attempt}/{MAX_SELF_HEALING_ATTEMPTS}] {activity}"),
                                        timestamp: now_timestamp(),
                                    });
                                }
                            }
                            _ = cancel_rx.changed() => break None,
                        }
                    }
                };
                let Some(repair_reply) = repair_reply else {
                    session.abort().await;
                    session.shutdown().await;
                    emit(CompileEvent::Cancelled {
                        slug,
                        message: "Compilation cancelled during self-healing repair.".to_string(),
                        timestamp: now_timestamp(),
                    });
                    return Err("Compilation cancelled".to_string());
                };

                match repair_reply {
                    Ok(reply) => {
                        if let Err(err) = (spec.materialize)(&spec.working_dir, &reply) {
                            emit(CompileEvent::Log {
                                slug: slug.clone(),
                                level: "warn".to_string(),
                                message: format!("Self-healing artifact note: {err}"),
                                timestamp: now_timestamp(),
                            });
                        }
                    }
                    Err(err) => {
                        session.shutdown().await;
                        emit(CompileEvent::Failed {
                            slug,
                            error: format!(
                                "Self-healing attempt {attempt}/{MAX_SELF_HEALING_ATTEMPTS} failed: {err}"
                            ),
                            timestamp: now_timestamp(),
                        });
                        return Err(err);
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Live Desktop Teach-Back Challenge
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTeachBackJson {
    reply: String,
    #[serde(default)]
    covered_rubric_indices: Vec<usize>,
    #[serde(default)]
    mastery_ready: Option<bool>,
}

pub fn parse_teach_back_model_response(
    raw: &str,
    rubric_len: usize,
    provider_label: String,
) -> TeachBackTurnResponse {
    if let Some(json_slice) = extract_json_candidate(raw) {
        if let Ok(parsed) = serde_json::from_str::<RawTeachBackJson>(json_slice) {
            let mut indices: Vec<usize> = parsed
                .covered_rubric_indices
                .into_iter()
                .filter(|&idx| idx < rubric_len)
                .collect();
            indices.sort_unstable();
            indices.dedup();
            let mastery_ready = parsed
                .mastery_ready
                .unwrap_or_else(|| rubric_len > 0 && indices.len() >= rubric_len);
            return TeachBackTurnResponse {
                reply: parsed.reply.trim().to_string(),
                covered_rubric_indices: indices,
                provider_label,
                mastery_ready,
            };
        }
    }

    TeachBackTurnResponse {
        reply: raw.trim().to_string(),
        covered_rubric_indices: Vec::new(),
        provider_label,
        mastery_ready: false,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderTestResult {
    pub provider_label: String,
    pub elapsed_ms: u64,
}

const PROVIDER_TEST_TIMEOUT: Duration = Duration::from_secs(60);

/// Sends one tiny prompt, because an installed tool or a stored key is not proof that
/// the provider accepts requests.
pub async fn run_provider_test(
    working_dir: PathBuf,
    backend: &dyn CompilerAgentBackend,
) -> Result<ProviderTestResult, String> {
    let started = std::time::Instant::now();
    let exchange = async {
        let mut session = backend
            .start_session(SessionLaunchOptions {
                working_dir,
                system_prompt: "This is a connection test. Do not use any tools.".to_string(),
                model: None,
            })
            .await?;
        let reply = session.send_turn("Reply with the single word OK.").await;
        session.shutdown().await;
        reply
    };
    let reply = tokio::time::timeout(PROVIDER_TEST_TIMEOUT, exchange)
        .await
        .map_err(|_| {
            format!(
                "{} did not answer within {} seconds.",
                backend.label(),
                PROVIDER_TEST_TIMEOUT.as_secs()
            )
        })??;
    if reply.trim().is_empty() {
        return Err(format!("{} connected but sent an empty reply.", backend.label()));
    }
    Ok(ProviderTestResult {
        provider_label: backend.label(),
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

pub async fn run_teach_back_turn(
    req: &TeachBackTurnRequest,
    working_dir: PathBuf,
    backend: &dyn CompilerAgentBackend,
) -> Result<TeachBackTurnResponse, String> {
    if req.user_message.trim().is_empty() {
        return Err("Please write an explanation before sending a teach-back turn.".to_string());
    }

    let rubric_lines = req
        .rubric_key_points
        .iter()
        .enumerate()
        .map(|(i, p)| format!("[{i}] {p}"))
        .collect::<Vec<_>>()
        .join("\n");
    let probe_lines = req
        .edge_case_probes
        .iter()
        .enumerate()
        .map(|(i, p)| format!("P{}: {p}", i + 1))
        .collect::<Vec<_>>()
        .join("\n");

    let system_prompt = format!(
        "You are roleplaying as \"{persona}\" conducting a live teach-back Socratic drill for the concept \"{node_title}\" (course `{slug}`).\n\
Opening challenge: \"{opening}\"\n\n\
Edge-case probes to challenge the learner with when gaps remain:\n{probe_lines}\n\n\
Rubric key points (0-based indices):\n{rubric_lines}\n\n\
Rules:\n\
- Be concise, rigorous, and Socratic (2-4 sentences). Never lecture or give away uncovered rubric points.\n\
- Push directly on the next uncovered edge case or vague claim.\n\
- Respond ONLY with JSON: {{\"reply\": \"<your Socratic response>\", \"coveredRubricIndices\": [<0-based indices substantively demonstrated by the learner across the conversation>], \"masteryReady\": <true|false>}}.",
        persona = req.persona,
        node_title = req.node_title,
        slug = req.slug,
        opening = req.opening_challenge
    );

    let mut transcript = String::new();
    for msg in &req.history {
        let label = if msg.role == "assistant" {
            req.persona.as_str()
        } else {
            "Learner"
        };
        transcript.push_str(&format!("{label}: {}\n\n", msg.content));
    }
    transcript.push_str(&format!("Learner: {}", req.user_message));

    let mut session = backend
        .start_session(SessionLaunchOptions {
            working_dir,
            system_prompt,
            model: None,
        })
        .await?;

    let raw_reply = session.send_turn(&transcript).await;
    session.shutdown().await;
    let raw_reply = raw_reply?;

    Ok(parse_teach_back_model_response(
        &raw_reply,
        req.rubric_key_points.len(),
        backend.label(),
    ))
}

fn validate_generated_bonus_block(
    raw: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let block: LessonBlock = serde_json::from_value(raw.clone())
        .map_err(|err| format!("Generated exercise failed LessonBlock validation: {err}"))?;
    match &block {
        LessonBlock::Prose { .. } | LessonBlock::InteractiveWidget { .. } => Err(
            "Generated bonus exercises must be interactive practice blocks (retrieval-gate, fault-sandbox, exercise-set, worked-example, design-drill, or teach-back-challenge)."
                .to_string(),
        ),
        _ => serde_json::to_value(&block)
            .map_err(|err| format!("Failed to serialize validated LessonBlock: {err}")),
    }
}

fn parse_node_tutor_response(
    raw: &str,
    valid_citation_ids: &[String],
    provider_label: String,
) -> NodeTutorResponse {
    if let Some(candidate) = extract_json_candidate(raw) {
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(candidate) {
            if let Some(reply) = parsed.get("reply").and_then(|v| v.as_str()) {
                let cited_ids: Vec<String> = parsed
                    .get("citedIds")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|item| item.as_str())
                            .filter(|id| valid_citation_ids.iter().any(|valid| valid == id))
                            .map(ToString::to_string)
                            .collect()
                    })
                    .unwrap_or_default();

                let (generated_block, generated_block_error) = match parsed.get("generatedBlock") {
                    Some(raw_block) if !raw_block.is_null() => {
                        match validate_generated_bonus_block(raw_block) {
                            Ok(valid) => (Some(valid), None),
                            Err(err) => (None, Some(err)),
                        }
                    }
                    _ => (None, None),
                };

                return NodeTutorResponse {
                    reply: reply.trim().to_string(),
                    cited_ids,
                    provider_label,
                    generated_block,
                    generated_block_error,
                };
            }
        }
    }

    NodeTutorResponse {
        reply: raw.trim().to_string(),
        cited_ids: Vec::new(),
        provider_label,
        generated_block: None,
        generated_block_error: None,
    }
}

fn mentor_stance_instructions(stance: &str) -> &'static str {
    match stance {
        "socratic" => {
            "STANCE: Socratic Guide.\n\
- Guide the learner with 1-2 targeted diagnostic questions instead of handing over the complete solution.\n\
- Point directly at the relevant invariant, live simulation parameter, or failing assertion so they can discover the fix."
        }
        "review" => {
            "STANCE: Review My Work.\n\
- Audit the learner's current code buffer, failing assertions, or active project milestone test output.\n\
- Identify concrete bugs, edge cases, complexity traps, and rubric gaps, prioritizing failing checks first."
        }
        "generate-exercise" => {
            "STANCE: Generate Bonus Exercise.\n\
- Produce a crisp explanation in `reply` AND a valid `generatedBlock` object conforming strictly to Atelier's `LessonBlockSchema`.\n\
- Allowed `generatedBlock.kind` values: `retrieval-gate`, `fault-sandbox`, `exercise-set`, `worked-example`, `design-drill`, or `teach-back-challenge`.\n\
- Never emit `prose` or `interactive-widget`.\n\
- Include complete required fields (for `retrieval-gate`: `modeOrigin: \"active-recall\"`, `timing`, `prompt`, `options[]` with `id`/`label`/`diagnosticFeedback`, `correctOptionId`; for `exercise-set`: `title`, `exercises[]` with `id`, `difficulty`, `runtime`, `prompt`, `starterCode`, `visibleTests[]`, `hintLadder[]`)."
        }
        _ => {
            "STANCE: Explain / Analogize.\n\
- Explain the concept clearly using a concrete engineering mental model or analogy.\n\
- Connect directly to the lesson prose, live simulation values, and authoritative provenance."
        }
    }
}

fn build_node_tutor_system_prompt(req: &NodeTutorRequest) -> String {
    let stance = req.stance.as_deref().unwrap_or("explain");

    let mut param_pairs: Vec<(&String, &f64)> = req.live_params.iter().collect();
    param_pairs.sort_by(|a, b| a.0.cmp(b.0));
    let params_block = if param_pairs.is_empty() {
        "(none)".to_string()
    } else {
        param_pairs
            .iter()
            .map(|(k, v)| format!("- {k} = {v}"))
            .collect::<Vec<_>>()
            .join("\n")
    };

    let citations_block = if req.citations.is_empty() {
        "(none)".to_string()
    } else {
        req.citations
            .iter()
            .map(|c| {
                let conflict = c
                    .conflict_note
                    .as_deref()
                    .map(|n| format!(" | Conflict note: {n}"))
                    .unwrap_or_default();
                format!(
                    "- [{}] ({}, {}, {}): {}{}",
                    c.id, c.source_type, c.timestamp, c.status, c.title, conflict
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    };

    let code_buffers_block = if req.code_buffers.is_empty() {
        "(none)".to_string()
    } else {
        req.code_buffers
            .iter()
            .map(|buf| {
                let failures = if buf.failed_assertions.is_empty() {
                    "None".to_string()
                } else {
                    buf.failed_assertions.join("; ")
                };
                let trimmed_code: String = buf.code.chars().take(2400).collect();
                format!(
                    "### {} ({}, {}/{} passed, modified={})\nFailing assertions: {}\n```\n{}\n```",
                    buf.label,
                    buf.runtime,
                    buf.passed_count,
                    buf.total_count,
                    buf.modified,
                    failures,
                    trimmed_code
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n")
    };

    let project_block = match &req.project_milestone {
        Some(pm) => {
            let test_summary = match pm.last_test_passed {
                Some(true) => "Last local test run: PASSED".to_string(),
                Some(false) => format!(
                    "Last local test run: FAILED\n{}",
                    pm.last_test_output
                        .as_deref()
                        .unwrap_or("")
                        .chars()
                        .take(1200)
                        .collect::<String>()
                ),
                None => "Last local test run: not run yet".to_string(),
            };
            let audit_summary = pm
                .last_audit_summary
                .as_deref()
                .map(|s| format!("\nLatest diff audit: {s}"))
                .unwrap_or_default();
            format!(
                "Project: {} — Milestone: {}\nBrief: {}\nAcceptance checks: {}\nRubric: {}\n{}{}",
                pm.project_title,
                pm.milestone_title,
                pm.milestone_brief,
                pm.acceptance_checks.join(" | "),
                pm.rubric.join(" | "),
                test_summary,
                audit_summary
            )
        }
        None => "(none)".to_string(),
    };

    let profile_block = match &req.learner_profile {
        Some(profile) => {
            let depth = if profile.explanation_depth.trim().is_empty() {
                "balanced"
            } else {
                profile.explanation_depth.as_str()
            };
            let mastered = if profile.mastered_concepts.is_empty() {
                "(none recorded)".to_string()
            } else {
                profile.mastered_concepts.join(", ")
            };
            let misconceptions = if profile.misconceptions.is_empty() {
                "(none recorded)".to_string()
            } else {
                profile.misconceptions.join(", ")
            };
            format!(
                "- Explanation depth preference: {depth}\n- Mastered concepts: {mastered}\n- Recurring misconceptions to watch: {misconceptions}"
            )
        }
        None => "(none)".to_string(),
    };

    let response_schema_hint = if stance == "generate-exercise" {
        r#"{"reply": "<your concise guidance>", "citedIds": ["<citation id>"], "generatedBlock": { ...valid LessonBlock JSON... }}"#
    } else {
        r#"{"reply": "<your grounded answer>", "citedIds": ["<citation id>"]}"#
    };

    format!(
        "You are the Atelier Learn Book Mentor for \"{node_title}\" (course `{slug}`).\n\n\
{stance_rules}\n\n\
Learner profile (cross-chapter memory):\n{profile}\n\n\
Active lesson prose:\n{prose}\n\n\
Live simulation parameters right now:\n{params}\n\n\
Live code buffers & test assertions:\n{code_buffers}\n\n\
Active milestone project context:\n{project}\n\n\
Node provenance citations (STRICT AUTHORITY ORDER: `tribal-override` > `authoritative` > `superseded-by-newer`):\n{citations}\n\n\
Rules:\n\
- Ground your answer strictly in the lesson prose, live simulation parameters, live code/test output, project rubric, and citations above.\n\
- NEVER contradict a `tribal-override` citation or recommend a `superseded-by-newer` spec.\n\
- Match the learner's explanation depth preference and watch for their recorded misconceptions.\n\
- Wrap code/identifiers in backticks.\n\
- Respond ONLY with JSON: {response_schema_hint}.",
        node_title = req.node_title,
        slug = req.slug,
        stance_rules = mentor_stance_instructions(stance),
        profile = profile_block,
        prose = req.prose_context,
        params = params_block,
        code_buffers = code_buffers_block,
        project = project_block,
        citations = citations_block,
        response_schema_hint = response_schema_hint
    )
}

pub async fn run_node_tutor_turn(
    req: &NodeTutorRequest,
    working_dir: PathBuf,
    backend: &dyn CompilerAgentBackend,
) -> Result<NodeTutorResponse, String> {
    if req.question.trim().is_empty() {
        return Err("Please enter a question for the Book Mentor.".to_string());
    }

    let system_prompt = build_node_tutor_system_prompt(req);

    let mut transcript = String::new();
    for msg in &req.history {
        let label = if msg.role == "assistant" {
            "Mentor"
        } else {
            "Learner"
        };
        transcript.push_str(&format!("{label}: {}\n\n", msg.content));
    }
    transcript.push_str(&format!("Learner: {}", req.question));

    let mut session = backend
        .start_session(SessionLaunchOptions {
            working_dir,
            system_prompt,
            model: None,
        })
        .await?;

    let raw_reply = session.send_turn(&transcript).await;
    session.shutdown().await;
    let raw_reply = raw_reply?;

    let valid_ids: Vec<String> = req.citations.iter().map(|c| c.id.clone()).collect();
    Ok(parse_node_tutor_response(
        &raw_reply,
        &valid_ids,
        backend.label(),
    ))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAuditRequest {
    pub slug: String,
    pub project_id: String,
    pub project_title: String,
    pub project_brief: String,
    pub milestone_id: String,
    pub milestone_title: String,
    pub milestone_brief: String,
    #[serde(default)]
    pub acceptance_checks: Vec<String>,
    #[serde(default)]
    pub rubric: Vec<String>,
    pub local_path: String,
    #[serde(default)]
    pub test_output: Option<String>,
    #[serde(default)]
    pub test_passed: Option<bool>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAuditFinding {
    pub category: String,
    pub severity: String,
    pub title: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAuditRubricItem {
    pub criterion: String,
    pub met: bool,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAuditResponse {
    pub summary: String,
    pub verdict: String,
    pub findings: Vec<ProjectAuditFinding>,
    pub rubric_coverage: Vec<ProjectAuditRubricItem>,
    pub provider_label: String,
    pub diff_stat: String,
    pub audited_at: String,
}

pub fn parse_project_audit_response(
    raw: &str,
    rubric: &[String],
    provider_label: String,
    diff_stat: String,
) -> ProjectAuditResponse {
    let audited_at = now_timestamp();
    if let Some(json_str) = extract_json_candidate(raw) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(json_str) {
            if let Some(summary) = val.get("summary").and_then(|v| v.as_str()) {
                let verdict = match val.get("verdict").and_then(|v| v.as_str()) {
                    Some("ready") => "ready",
                    Some("incomplete") => "incomplete",
                    _ => "needs-work",
                }
                .to_string();

                let findings = val
                    .get("findings")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|item| {
                                let title = item.get("title")?.as_str()?.trim().to_string();
                                let detail = item.get("detail")?.as_str()?.trim().to_string();
                                if title.is_empty() && detail.is_empty() {
                                    return None;
                                }
                                let category = match item.get("category").and_then(|v| v.as_str()) {
                                    Some("complexity") => "complexity",
                                    Some("edge-case") => "edge-case",
                                    Some("correctness") => "correctness",
                                    _ => "rubric",
                                }
                                .to_string();
                                let severity = match item.get("severity").and_then(|v| v.as_str()) {
                                    Some("pass") => "pass",
                                    Some("fail") => "fail",
                                    _ => "warn",
                                }
                                .to_string();
                                Some(ProjectAuditFinding {
                                    category,
                                    severity,
                                    title,
                                    detail,
                                })
                            })
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();

                let rubric_coverage = val
                    .get("rubricCoverage")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|item| {
                                let criterion = item.get("criterion")?.as_str()?.trim().to_string();
                                let met = item.get("met").and_then(|v| v.as_bool()).unwrap_or(false);
                                let note = item
                                    .get("note")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("")
                                    .trim()
                                    .to_string();
                                Some(ProjectAuditRubricItem {
                                    criterion,
                                    met,
                                    note,
                                })
                            })
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_else(|| {
                        rubric
                            .iter()
                            .map(|c| ProjectAuditRubricItem {
                                criterion: c.clone(),
                                met: verdict == "ready",
                                note: "Evaluated against workspace diff.".to_string(),
                            })
                            .collect()
                    });

                return ProjectAuditResponse {
                    summary: summary.trim().to_string(),
                    verdict,
                    findings,
                    rubric_coverage,
                    provider_label,
                    diff_stat,
                    audited_at,
                };
            }
        }
    }

    ProjectAuditResponse {
        summary: raw.trim().to_string(),
        verdict: "needs-work".to_string(),
        findings: Vec::new(),
        rubric_coverage: rubric
            .iter()
            .map(|c| ProjectAuditRubricItem {
                criterion: c.clone(),
                met: false,
                note: "Review the audit summary above.".to_string(),
            })
            .collect(),
        provider_label,
        diff_stat,
        audited_at,
    }
}

pub async fn run_project_milestone_audit(
    req: &ProjectAuditRequest,
    diff: &crate::project_workspace::WorkspaceDiffSnapshot,
    working_dir: PathBuf,
    backend: &dyn CompilerAgentBackend,
) -> Result<ProjectAuditResponse, String> {
    let acceptance_list = if req.acceptance_checks.is_empty() {
        "(none specified)".to_string()
    } else {
        req.acceptance_checks
            .iter()
            .enumerate()
            .map(|(i, c)| format!("{}. {c}", i + 1))
            .collect::<Vec<_>>()
            .join("\n")
    };

    let rubric_list = if req.rubric.is_empty() {
        "(none specified)".to_string()
    } else {
        req.rubric
            .iter()
            .enumerate()
            .map(|(i, r)| format!("{}. {r}", i + 1))
            .collect::<Vec<_>>()
            .join("\n")
    };

    let test_context = match (&req.test_passed, &req.test_output) {
        (Some(passed), Some(out)) => {
            let clipped: String = out.chars().take(4000).collect();
            format!(
                "Latest allowlisted test run: {}\n```\n{clipped}\n```",
                if *passed { "PASSED" } else { "FAILED" }
            )
        }
        (Some(passed), None) => format!(
            "Latest allowlisted test run: {}",
            if *passed { "PASSED" } else { "FAILED" }
        ),
        _ => "No local test run recorded yet.".to_string(),
    };

    let learner_notes = req
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("(none)");

    let diff_body = if diff.diff_text.trim().is_empty() {
        "(no uncommitted diff or source changes found in workspace)".to_string()
    } else {
        diff.diff_text.clone()
    };

    let system_prompt = format!(
        "You are a staff-level engineering mentor conducting a strictly READ-ONLY code audit of a learner's milestone implementation for the Atelier Learn project \"{project_title}\" (milestone \"{milestone_title}\").\n\n\
Project brief:\n{project_brief}\n\n\
Milestone brief:\n{milestone_brief}\n\n\
Acceptance checks:\n{acceptance_list}\n\n\
Evaluation rubric:\n{rubric_list}\n\n\
Rules:\n\
- DO NOT modify, create, or delete any files or run mutating commands. Your review is strictly read-only.\n\
- Ground every finding in the provided git diff / source snapshot and test output.\n\
- Specifically evaluate: (1) rubric coverage, (2) time/space complexity & scalability, (3) edge cases & failure handling, and (4) correctness.\n\
- Respond ONLY with valid JSON matching:\n\
{{\n\
  \"summary\": \"2-4 crisp sentences summarizing readiness and top next action\",\n\
  \"verdict\": \"ready\" | \"needs-work\" | \"incomplete\",\n\
  \"findings\": [{{ \"category\": \"rubric\"|\"complexity\"|\"edge-case\"|\"correctness\", \"severity\": \"pass\"|\"warn\"|\"fail\", \"title\": \"...\", \"detail\": \"...\" }}],\n\
  \"rubricCoverage\": [{{ \"criterion\": \"<exact rubric criterion>\", \"met\": true|false, \"note\": \"<1 concise sentence>\" }}]\n\
}}",
        project_title = req.project_title,
        milestone_title = req.milestone_title,
        project_brief = req.project_brief,
        milestone_brief = req.milestone_brief,
    );

    let user_prompt = format!(
        "Workspace summary: {stat} ({files})\n\n\
{test_context}\n\n\
Learner architecture notes:\n{learner_notes}\n\n\
Read-only diff / source snapshot:\n```diff\n{diff_body}\n```",
        stat = diff.diff_stat,
        files = if diff.changed_files.is_empty() {
            "no changed files".to_string()
        } else {
            diff.changed_files.join(", ")
        },
    );

    let mut session = backend
        .start_session(SessionLaunchOptions {
            working_dir,
            system_prompt,
            model: None,
        })
        .await?;

    let raw_reply = session.send_turn(&user_prompt).await;
    session.shutdown().await;
    let raw_reply = raw_reply?;

    Ok(parse_project_audit_response(
        &raw_reply,
        &req.rubric,
        backend.label(),
        diff.diff_stat.clone(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};

    static COMPILER_TMP_ID: AtomicU64 = AtomicU64::new(0);

    fn temp_course_dir(prefix: &str) -> PathBuf {
        let id = COMPILER_TMP_ID.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "atelier-compiler-{prefix}-{}-{id}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp course dir");
        dir
    }

    fn sample_request(slug: &str) -> CourseRequest {
        serde_json::from_value(serde_json::json!({
            "slug": slug,
            "topic": "Consistent Hashing Ring Dynamics",
            "goal": "on-call-readiness",
            "timeBudget": { "days": 2, "minutesPerDay": 45 },
            "priorKnowledge": "intermediate",
            "modeWeights": {
                "explorable": 40,
                "active-recall": 20,
                "deliberate-practice": 20,
                "teach-back": 20,
                "skip-what-you-know": 0,
                "real-world-practice": 0
            },
            "sources": {
                "useWebSearch": true,
                "useContext7": true,
                "confluenceSpaces": [],
                "jiraProjects": [],
                "slackChannels": [],
                "githubRepos": [],
                "localPaths": []
            },
            "preferredStudio": "instrument",
            "allowDynamicStudioSwitch": true
        }))
        .expect("valid sample request")
    }

    fn valid_manifest_json(slug: &str) -> serde_json::Value {
        serde_json::json!({
            "version": "1.0",
            "compiledAt": "2026-12-18T11:00:00Z",
            "request": sample_request(slug),
            "citations": [
                {
                    "id": "cit-1",
                    "sourceType": "paper",
                    "title": "Consistent Hashing and Random Trees",
                    "timestamp": "2026-12-01T00:00:00Z",
                    "status": "authoritative"
                }
            ],
            "calibrationQuestions": [
                {
                    "id": "cal-1",
                    "unlocksNodeId": "ring-vnodes",
                    "question": "Why do virtual nodes reduce load variance?",
                    "options": ["More hash points per host", "Disables replication"],
                    "correctIndex": 0
                }
            ],
            "nodes": [
                {
                    "id": "ring-vnodes",
                    "title": "Virtual Nodes & Load Variance",
                    "dayIndex": 1,
                    "estimatedMinutes": 25,
                    "prerequisites": [],
                    "prunedByTimeBudget": false,
                    "activeModes": ["explorable"],
                    "position": { "x": 100, "y": 100 },
                    "blocks": [
                        {
                            "kind": "prose",
                            "markdown": "Adding {{scrub:vnodes}} virtual nodes shrinks hot-shard skew.",
                            "citationIds": ["cit-1"]
                        },
                        {
                            "kind": "interactive-widget",
                            "modeOrigin": "explorable",
                            "widgetComponent": "HashRingSim",
                            "caption": "Scrub virtual node count to inspect shard skew.",
                            "initialParams": { "vnodes": 16 }
                        }
                    ]
                }
            ],
            "capstone": {
                "title": "Rebalance a Hot Shard",
                "brief": "Tune vnode weights without exceeding 15% key movement.",
                "estimatedMinutes": 20,
                "evaluationRubric": ["Key movement stays bounded"]
            }
        })
    }

    const VALID_WIDGET_TSX: &str = r#"
import React from "react";
import { SimulationFrame, ScrubbableNumber } from "@atelier/ui-primitives";

export function HashRingSim({
  params,
  setParam,
  resetParams,
  caption,
}: {
  params: Record<string, number>;
  setParam: (name: string, value: number) => void;
  resetParams: () => void;
  caption: string;
}) {
  const vnodes = params.vnodes ?? 16;
  return (
    <SimulationFrame title="Hash Ring" caption={caption} onReset={resetParams}>
      <ScrubbableNumber label="VNodes" value={vnodes} min={1} max={128} onChange={(v) => setParam("vnodes", v)} />
    </SimulationFrame>
  );
}
"#;

    struct ScriptedBackend {
        turns: Arc<Vec<String>>,
        received_prompts: Arc<Mutex<Vec<String>>>,
    }

    struct ScriptedSession {
        turns: Arc<Vec<String>>,
        index: AtomicUsize,
        received_prompts: Arc<Mutex<Vec<String>>>,
    }

    #[async_trait]
    impl CompilerSession for ScriptedSession {
        async fn send_turn(&mut self, prompt: &str) -> Result<String, String> {
            self.received_prompts
                .lock()
                .unwrap()
                .push(prompt.to_string());
            let idx = self.index.fetch_add(1, Ordering::Relaxed);
            Ok(self
                .turns
                .get(idx)
                .cloned()
                .unwrap_or_else(|| "{}".to_string()))
        }

        async fn abort(&mut self) {}
        async fn shutdown(&mut self) {}
    }

    #[async_trait]
    impl CompilerAgentBackend for ScriptedBackend {
        fn label(&self) -> String {
            "Mock Scripted Compiler".to_string()
        }

        async fn start_session(
            &self,
            _opts: SessionLaunchOptions,
        ) -> Result<Box<dyn CompilerSession>, String> {
            Ok(Box::new(ScriptedSession {
                turns: Arc::clone(&self.turns),
                index: AtomicUsize::new(0),
                received_prompts: Arc::clone(&self.received_prompts),
            }))
        }
    }

    #[test]
    fn parses_byok_model_catalog_payloads_across_providers() {
        let anthropic = serde_json::json!({
            "data": [
                { "id": "claude-sonnet-4-5", "display_name": "Claude Sonnet 4.5" },
                { "id": "claude-opus-4-5", "display_name": "Claude Opus 4.5" }
            ]
        });
        let parsed_ant = parse_byok_models_response(ByokProviderKind::Anthropic, &anthropic);
        assert_eq!(parsed_ant.len(), 2);
        assert_eq!(parsed_ant[0].id, "claude-opus-4-5");
        assert_eq!(parsed_ant[1].name, "Claude Sonnet 4.5");

        let gemini = serde_json::json!({
            "data": [
                { "id": "models/gemini-2.5-pro" },
                { "id": "gemini-2.5-flash" }
            ]
        });
        let parsed_gem = parse_byok_models_response(ByokProviderKind::Gemini, &gemini);
        assert_eq!(
            parsed_gem.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            vec!["gemini-2.5-flash", "gemini-2.5-pro"]
        );

        let ollama = serde_json::json!({
            "models": [
                { "name": "qwen2.5-coder:14b" },
                { "name": "llama3.3:latest" }
            ]
        });
        let parsed_ol = parse_byok_models_response(ByokProviderKind::Ollama, &ollama);
        assert_eq!(parsed_ol.len(), 2);
        assert_eq!(parsed_ol[0].category.as_deref(), Some("local"));
    }

    #[test]
    fn parses_opencode_models_and_builds_cli_agent_command_args() {
        let parsed = parse_opencode_models_output(
            "opencode/big-pickle\nanthropic/claude-sonnet-4-5\n\nwarning: ignored line with spaces\nopencode/big-pickle\n",
        );
        assert_eq!(
            parsed.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            vec!["anthropic/claude-sonnet-4-5", "opencode/big-pickle"]
        );
        assert_eq!(parsed[0].category.as_deref(), Some("anthropic"));

        let (claude_args, claude_stdin) =
            build_cli_agent_command_args(CliAgentKind::Claude, Some("claude-sonnet-4-5"), "hello");
        assert!(claude_stdin);
        assert!(claude_args.contains(&"--permission-mode".to_string()));
        assert!(claude_args.contains(&"bypassPermissions".to_string()));
        assert!(claude_args.contains(&"--model".to_string()));
        assert!(claude_args.contains(&"claude-sonnet-4-5".to_string()));

        let (opencode_args, opencode_stdin) =
            build_cli_agent_command_args(CliAgentKind::Opencode, Some("opencode/big-pickle"), "hello");
        assert!(!opencode_stdin);
        assert_eq!(opencode_args[0], "run");
        assert!(opencode_args.contains(&"--auto".to_string()));
        assert!(opencode_args.contains(&"--archived".to_string()));
        assert_eq!(opencode_args.last().map(String::as_str), Some("hello"));

        let (codex_args, codex_stdin) =
            build_cli_agent_command_args(CliAgentKind::Codex, Some("gpt-5.3-codex"), "hello");
        assert!(codex_stdin);
        assert_eq!(codex_args[0], "exec");
        assert!(codex_args.contains(&"--full-auto".to_string()));
        assert!(codex_args.contains(&"--skip-git-repo-check".to_string()));
        assert_eq!(codex_args.last().map(String::as_str), Some("-"));
    }

    #[test]
    fn enforces_read_only_mcp_and_write_confinement_guardrails() {
        assert!(is_read_only_mcp_tool("context7:query-docs"));
        assert!(is_read_only_mcp_tool("github:get_file_contents"));
        assert!(is_read_only_mcp_tool("mcp__github__search_code"));
        assert!(is_read_only_mcp_tool("atlassian/list_issues"));
        assert!(is_read_only_mcp_tool("filesystem:readFile"));

        assert!(!is_read_only_mcp_tool("github:create_pull_request"));
        assert!(!is_read_only_mcp_tool("github:push_files"));
        assert!(!is_read_only_mcp_tool("slack:post_message"));
        assert!(!is_read_only_mcp_tool("atlassian:update_issue"));
        assert!(!is_read_only_mcp_tool("github:merge_pull_request"));
        assert!(!is_read_only_mcp_tool(""));
        assert!(!is_read_only_mcp_tool("unknown_custom_action"));

        let course_dir = Path::new("/tmp/atelier/courses/redis");

        let read_req = PermissionRequestData {
            kind: Some(PermissionRequestKind::Mcp),
            tool_call_id: None,
            managed_approval_required: None,
            managed_settings_enabled: false,
            extra: serde_json::json!({ "toolName": "github:get_pull_request" }),
        };
        assert!(evaluate_compiler_permission(&read_req, course_dir).is_ok());

        let write_mcp_req = PermissionRequestData {
            kind: Some(PermissionRequestKind::Mcp),
            tool_call_id: None,
            managed_approval_required: None,
            managed_settings_enabled: false,
            extra: serde_json::json!({ "toolName": "github:create_issue" }),
        };
        assert!(evaluate_compiler_permission(&write_mcp_req, course_dir).is_err());

        let escape_write = PermissionRequestData {
            kind: Some(PermissionRequestKind::Write),
            tool_call_id: None,
            managed_approval_required: None,
            managed_settings_enabled: false,
            extra: serde_json::json!({ "path": "/etc/hosts" }),
        };
        assert!(evaluate_compiler_permission(&escape_write, course_dir).is_err());

        let dotdot_write = PermissionRequestData {
            kind: Some(PermissionRequestKind::Write),
            tool_call_id: None,
            managed_approval_required: None,
            managed_settings_enabled: false,
            extra: serde_json::json!({ "path": "../../book.json" }),
        };
        let chapter_root = course_dir.join("chapters").join("ch-01");
        assert!(evaluate_compiler_permission(&dotdot_write, &chapter_root).is_err());

        let confined_write = PermissionRequestData {
            kind: Some(PermissionRequestKind::Write),
            tool_call_id: None,
            managed_approval_required: None,
            managed_settings_enabled: false,
            extra: serde_json::json!({ "path": "/tmp/atelier/courses/redis/manifest.json" }),
        };
        assert!(evaluate_compiler_permission(&confined_write, course_dir).is_ok());

        let push_shell = PermissionRequestData {
            kind: Some(PermissionRequestKind::Shell),
            tool_call_id: None,
            managed_approval_required: None,
            managed_settings_enabled: false,
            extra: serde_json::json!({ "command": "git push origin main" }),
        };
        assert!(evaluate_compiler_permission(&push_shell, course_dir).is_err());
    }

    #[test]
    fn loads_offline_bundled_skills_from_workspace() {
        let workspace_skills = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join(".agents")
            .join("skills");
        let loaded = load_bundled_skills(&[workspace_skills]);
        assert!(loaded.skills.contains_key("compile-course"));
        assert!(loaded.skills.contains_key("learning-modes"));
        assert!(loaded.skills.contains_key("interactive-visuals"));
    }

    #[tokio::test]
    async fn self_healing_loop_repairs_broken_manifest_and_oxc_widget_errors() {
        let slug = "hash-ring-heal";
        let course_dir = temp_course_dir("heal");

        // Turn 1: invalid manifest (bad version + unknown citation) AND widget importing `fs`
        let mut bad_manifest = valid_manifest_json(slug);
        bad_manifest["version"] = serde_json::json!("0.9");
        let bad_turn = serde_json::json!({
            "manifest": bad_manifest,
            "widgets": {
                "HashRingSim.tsx": r#"import fs from "fs"; export const HashRingSim = () => fs;"#
            }
        })
        .to_string();

        // Turn 2: repairs manifest & widget cleanly
        let fixed_turn = serde_json::json!({
            "manifest": valid_manifest_json(slug),
            "widgets": {
                "HashRingSim.tsx": VALID_WIDGET_TSX
            }
        })
        .to_string();

        let prompts = Arc::new(Mutex::new(Vec::new()));
        let backend = ScriptedBackend {
            turns: Arc::new(vec![bad_turn, fixed_turn]),
            received_prompts: Arc::clone(&prompts),
        };

        let registry = CompileCancelRegistry::default();
        let (rx, _guard) = registry.register(slug).unwrap();
        let mut events = Vec::new();

        let manifest = run_course_compile_pipeline(
            sample_request(slug),
            course_dir.clone(),
            BundledSkillSet::default(),
            &backend,
            rx,
            |ev| events.push(ev),
        )
        .await
        .expect("self-healing turn 1 should recover and pass validation");

        assert_eq!(manifest.request.slug, slug);

        // Verify all 6 typed phases streamed in order
        let phases: Vec<CompilePhase> = events
            .iter()
            .filter_map(|e| match e {
                CompileEvent::Progress { phase, .. } => Some(*phase),
                _ => None,
            })
            .collect();
        assert!(phases.contains(&CompilePhase::DiscoveringSources));
        assert!(phases.contains(&CompilePhase::ReconcilingStaleness));
        assert!(phases.contains(&CompilePhase::PlanningDAG));
        assert!(phases.contains(&CompilePhase::SynthesizingWidgets));
        assert!(phases.contains(&CompilePhase::ValidatingArtifacts));
        assert_eq!(phases.last(), Some(&CompilePhase::Completed));

        // Verify SelfHealingAttempt event streamed with exact diagnostics
        let heal_events: Vec<&Vec<String>> = events
            .iter()
            .filter_map(|e| match e {
                CompileEvent::SelfHealingAttempt {
                    attempt,
                    max_attempts,
                    diagnostics,
                    ..
                } => {
                    assert_eq!(*attempt, 1);
                    assert_eq!(*max_attempts, 3);
                    Some(diagnostics)
                }
                _ => None,
            })
            .collect();
        assert_eq!(heal_events.len(), 1);
        assert!(heal_events[0].iter().any(|d| d.contains("version must be")));
        assert!(heal_events[0].iter().any(|d| d.contains("Unauthorized import \"fs\"")));

        // Verify exact diagnostics were fed back to the active agent session on turn 2
        let recorded = prompts.lock().unwrap();
        assert_eq!(recorded.len(), 2);
        assert!(recorded[1].contains("Unauthorized import \"fs\""));
        assert!(recorded[1].contains("version must be \"1.0\""));

        let _ = fs::remove_dir_all(&course_dir);
    }

    #[tokio::test]
    async fn stops_after_three_failed_self_healing_attempts() {
        let slug = "hash-ring-fail";
        let course_dir = temp_course_dir("max-retries");

        let broken_turn = serde_json::json!({
            "manifest": valid_manifest_json(slug),
            "widgets": {
                "HashRingSim.tsx": "export function HashRingSim() { const x = (1 + ; return <div/>; }"
            }
        })
        .to_string();

        let backend = ScriptedBackend {
            turns: Arc::new(vec![
                broken_turn.clone(),
                broken_turn.clone(),
                broken_turn.clone(),
                broken_turn,
            ]),
            received_prompts: Arc::new(Mutex::new(Vec::new())),
        };

        let registry = CompileCancelRegistry::default();
        let (rx, _guard) = registry.register(slug).unwrap();
        let mut events = Vec::new();

        let err = run_course_compile_pipeline(
            sample_request(slug),
            course_dir.clone(),
            BundledSkillSet::default(),
            &backend,
            rx,
            |ev| events.push(ev),
        )
        .await
        .expect_err("must fail after 3 repair turns");

        assert!(err.contains("after 3 self-healing attempt(s)"));
        let heal_count = events
            .iter()
            .filter(|e| matches!(e, CompileEvent::SelfHealingAttempt { .. }))
            .count();
        assert_eq!(heal_count, 3);
        assert!(matches!(events.last(), Some(CompileEvent::Failed { .. })));

        let _ = fs::remove_dir_all(&course_dir);
    }

    #[tokio::test]
    async fn cancels_active_compile_via_registry() {
        let slug = "hash-ring-cancel";
        let course_dir = temp_course_dir("cancel");
        let backend = ScriptedBackend {
            turns: Arc::new(vec![]),
            received_prompts: Arc::new(Mutex::new(Vec::new())),
        };
        let registry = CompileCancelRegistry::default();
        let (rx, _guard) = registry.register(slug).unwrap();
        assert!(registry.cancel(slug));

        let mut events = Vec::new();
        let err = run_course_compile_pipeline(
            sample_request(slug),
            course_dir.clone(),
            BundledSkillSet::default(),
            &backend,
            rx,
            |ev| events.push(ev),
        )
        .await
        .expect_err("cancelled compile must return Err");

        assert!(err.contains("cancelled"));
        assert!(matches!(events.last(), Some(CompileEvent::Cancelled { .. })));

        let _ = fs::remove_dir_all(&course_dir);
    }

    #[tokio::test]
    async fn executes_live_teach_back_turn_and_parses_rubric_coverage() {
        let dir = temp_course_dir("teach-back");
        let backend = ScriptedBackend {
            turns: Arc::new(vec![
                r#"```json
{"reply": "Good point on quorum intersection — now what if a stale leader wakes up from a GC pause?", "coveredRubricIndices": [0, 99], "masteryReady": false}
```"#
                    .to_string(),
            ]),
            received_prompts: Arc::new(Mutex::new(Vec::new())),
        };

        let res = run_teach_back_turn(
            &TeachBackTurnRequest {
                slug: "raft-safety".to_string(),
                node_id: "election-safety".to_string(),
                node_title: "Leader Election Safety".to_string(),
                persona: "Skeptical Staff SRE".to_string(),
                opening_challenge: "Why can't two leaders exist in one term?".to_string(),
                edge_case_probes: vec![
                    "What happens during a 2/3 partition?".to_string(),
                    "What if a stale leader wakes up after a GC pause?".to_string(),
                ],
                rubric_key_points: vec![
                    "Any two majorities share at least one voter".to_string(),
                    "Each server votes at most once per term".to_string(),
                ],
                history: vec![],
                user_message: "Because any two quorums overlap by at least one node.".to_string(),
            },
            dir.clone(),
            &backend,
        )
        .await
        .expect("teach-back turn should succeed");

        assert!(res.reply.contains("GC pause"));
        // Out-of-bounds index 99 must be filtered out safely
        assert_eq!(res.covered_rubric_indices, vec![0]);
        assert!(!res.mastery_ready);
        assert_eq!(res.provider_label, "Mock Scripted Compiler");

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn executes_citation_grounded_node_tutor_and_filters_unknown_citations() {
        let dir = temp_course_dir("tutor");
        let prompts = Arc::new(Mutex::new(Vec::new()));
        let backend = ScriptedBackend {
            turns: Arc::new(vec![serde_json::json!({
                "reply": "Per Slack #inc-402, always use atomic Lua `EVALSHA` with `burstCapacity=12`.",
                "citedIds": ["cit-override", "cit-hallucinated"]
            })
            .to_string()]),
            received_prompts: Arc::clone(&prompts),
        };

        let mut live_params = HashMap::new();
        live_params.insert("burstCapacity".to_string(), 12.0);

        let res = run_node_tutor_turn(
            &NodeTutorRequest {
                slug: "distributed-rate-limiting".to_string(),
                node_id: "window-algorithms".to_string(),
                node_title: "Token Bucket vs. Sliding Window Log".to_string(),
                prose_context: "Legacy fixed windows doubled load at boundaries.".to_string(),
                live_params,
                citations: vec![NodeTutorCitation {
                    id: "cit-override".to_string(),
                    source_type: "slack".to_string(),
                    title: "Slack #inc-402 Postmortem".to_string(),
                    timestamp: "2026-11-08T21:15:00Z".to_string(),
                    status: "tribal-override".to_string(),
                    conflict_note: Some("Overrides 2024 Confluence spec.".to_string()),
                }],
                history: vec![],
                question: "Why did we ban fixed windows?".to_string(),
                stance: None,
                code_buffers: vec![],
                project_milestone: None,
                learner_profile: None,
            },
            dir.clone(),
            &backend,
        )
        .await
        .expect("node tutor turn should succeed");

        assert!(res.reply.contains("EVALSHA"));
        assert_eq!(res.cited_ids, vec!["cit-override".to_string()]);
        assert_eq!(res.provider_label, "Mock Scripted Compiler");
        assert!(res.generated_block.is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn mentor_stance_injects_code_buffers_profile_and_project_milestone() {
        let dir = temp_course_dir("mentor-review");
        let prompts = Arc::new(Mutex::new(Vec::new()));
        let backend = ScriptedBackend {
            turns: Arc::new(vec![serde_json::json!({
                "reply": "Check your off-by-one boundary when `right` equals `nums.len()`.",
                "citedIds": []
            })
            .to_string()]),
            received_prompts: Arc::clone(&prompts),
        };

        let req = NodeTutorRequest {
            slug: "dsa-book".to_string(),
            node_id: "ch-01::binary-search".to_string(),
            node_title: "Binary Search Invariants".to_string(),
            prose_context: "Maintain the half-open interval `[lo, hi)`.".to_string(),
            live_params: HashMap::new(),
            citations: vec![],
            history: vec![],
            question: "Review my current attempt.".to_string(),
            stance: Some("review".to_string()),
            code_buffers: vec![MentorCodeBuffer {
                label: "Lower Bound Drill".to_string(),
                runtime: "typescript".to_string(),
                code: "function lowerBound(a, t) { return 0; }".to_string(),
                modified: true,
                passed_count: 1,
                total_count: 2,
                failed_assertions: vec!["Empty array returns 0".to_string()],
            }],
            project_milestone: Some(MentorProjectContext {
                project_id: "proj-index".to_string(),
                project_title: "Inverted Index Engine".to_string(),
                milestone_id: "m1".to_string(),
                milestone_title: "Posting List Intersection".to_string(),
                milestone_brief: "Intersect sorted posting lists in O(m+n).".to_string(),
                acceptance_checks: vec!["Handles empty posting list".to_string()],
                rubric: vec!["Zero quadratic scans".to_string()],
                last_test_passed: Some(false),
                last_test_output: Some("FAIL test_empty_list".to_string()),
                last_audit_summary: None,
            }),
            learner_profile: Some(LearnerProfile {
                mastered_concepts: vec!["Two Pointers".to_string()],
                misconceptions: vec!["Off-by-one on inclusive hi".to_string()],
                explanation_depth: "concise".to_string(),
            }),
        };

        let sys_prompt = build_node_tutor_system_prompt(&req);
        assert!(sys_prompt.contains("STANCE: Review My Work."));
        assert!(sys_prompt.contains("Lower Bound Drill"));
        assert!(sys_prompt.contains("Empty array returns 0"));
        assert!(sys_prompt.contains("Inverted Index Engine"));
        assert!(sys_prompt.contains("FAIL test_empty_list"));
        assert!(sys_prompt.contains("Off-by-one on inclusive hi"));
        assert!(sys_prompt.contains("concise"));

        let res = run_node_tutor_turn(&req, dir.clone(), &backend)
            .await
            .expect("mentor review turn should succeed");

        assert!(res.reply.contains("off-by-one"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn mentor_validates_generated_bonus_block_and_rejects_invalid_or_prose_blocks() {
        let dir = temp_course_dir("mentor-gen");
        let valid_block = serde_json::json!({
            "kind": "retrieval-gate",
            "modeOrigin": "active-recall",
            "timing": "interleaved-check",
            "prompt": "What happens if burstCapacity drops below 1?",
            "options": [
                { "id": "a", "label": "All requests are rejected", "diagnosticFeedback": "Correct: no token can ever be acquired." },
                { "id": "b", "label": "Requests bypass the limiter", "diagnosticFeedback": "No, token acquisition fails when tokens < 1." }
            ],
            "correctOptionId": "a"
        });

        let parsed_valid = parse_node_tutor_response(
            &serde_json::json!({
                "reply": "Here is an edge-case check.",
                "citedIds": [],
                "generatedBlock": valid_block
            })
            .to_string(),
            &[],
            "Mock".to_string(),
        );
        assert!(parsed_valid.generated_block.is_some());
        assert!(parsed_valid.generated_block_error.is_none());

        // Prose blocks are rejected as bonus exercises
        let parsed_prose = parse_node_tutor_response(
            &serde_json::json!({
                "reply": "Here is prose.",
                "citedIds": [],
                "generatedBlock": { "kind": "prose", "markdown": "Just text", "citationIds": [] }
            })
            .to_string(),
            &[],
            "Mock".to_string(),
        );
        assert!(parsed_prose.generated_block.is_none());
        assert!(parsed_prose
            .generated_block_error
            .as_deref()
            .unwrap_or("")
            .contains("interactive practice blocks"));

        // Malformed schema is rejected safely without failing the reply
        let parsed_bad = parse_node_tutor_response(
            &serde_json::json!({
                "reply": "Broken exercise attempt.",
                "citedIds": [],
                "generatedBlock": { "kind": "exercise-set", "title": "Missing exercises" }
            })
            .to_string(),
            &[],
            "Mock".to_string(),
        );
        assert_eq!(parsed_bad.reply, "Broken exercise attempt.");
        assert!(parsed_bad.generated_block.is_none());
        assert!(parsed_bad.generated_block_error.is_some());

        let _ = fs::remove_dir_all(&dir);
    }

    const BOOK_SLUG: &str = "retrieval-foundations";

    fn fixture_json(relative: &str) -> serde_json::Value {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("packages/schema/fixtures/retrieval-foundations")
            .join(relative);
        serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
    }

    fn scripted(turns: Vec<String>) -> (ScriptedBackend, Arc<Mutex<Vec<String>>>) {
        let prompts = Arc::new(Mutex::new(Vec::new()));
        let backend = ScriptedBackend {
            turns: Arc::new(turns),
            received_prompts: Arc::clone(&prompts),
        };
        (backend, prompts)
    }

    fn heal_count(events: &[CompileEvent]) -> usize {
        events
            .iter()
            .filter(|e| matches!(e, CompileEvent::SelfHealingAttempt { .. }))
            .count()
    }

    #[tokio::test]
    async fn drafts_a_blueprint_and_self_heals_invalid_chapter_order() {
        let course_dir = temp_course_dir("blueprint");
        let request: CourseRequest = serde_json::from_value(fixture_json("request.json")).unwrap();
        let mut good = fixture_json("book.json");
        good["chapters"][0]["status"] = serde_json::json!("planned");
        let mut bad = good.clone();
        bad["chapters"][1]["order"] = serde_json::json!(9);
        let (backend, prompts) = scripted(vec![
            serde_json::json!({ "book": bad }).to_string(),
            serde_json::json!({ "book": good }).to_string(),
        ]);
        let (rx, _guard) = CompileCancelRegistry::default().register(BOOK_SLUG).unwrap();
        let mut events = Vec::new();

        let book = run_blueprint_compile_pipeline(
            request,
            course_dir.clone(),
            BundledSkillSet::default(),
            &backend,
            rx,
            |ev| events.push(ev),
        )
        .await
        .expect("blueprint repaired");

        assert_eq!(book.chapters.len(), 3);
        assert_eq!(heal_count(&events), 1);
        assert!(course_dir.join("request.json").exists());
        assert!(!course_dir.join("manifest.json").exists());
        let prompts = prompts.lock().unwrap();
        assert!(prompts[0].contains("total at most 840 minutes"));
        assert!(prompts[1].contains("order must be 2 (got 9)"));

        let _ = fs::remove_dir_all(&course_dir);
    }

    #[tokio::test]
    async fn compiles_a_chapter_with_learner_context_and_self_healing() {
        let course_dir = temp_course_dir("chapter");
        write_pretty_json(&course_dir.join("book.json"), &fixture_json("book.json")).unwrap();

        let node = |id: &str| {
            serde_json::json!({
                "id": id, "title": id, "dayIndex": 1, "estimatedMinutes": 40,
                "prerequisites": [], "activeModes": ["explorable"],
                "position": { "x": 0, "y": 0 },
                "blocks": [{ "kind": "prose", "markdown": "Text.", "citationIds": [] }]
            })
        };
        let manifest = |nodes: Vec<serde_json::Value>| {
            serde_json::json!({ "manifest": {
                "version": "1.0", "compiledAt": "2026-12-23T00:00:00Z",
                "bookSlug": BOOK_SLUG, "chapterId": "ch-02-dense-retrieval",
                "citations": [], "calibrationQuestions": [], "nodes": nodes
            }})
            .to_string()
        };
        let (backend, prompts) = scripted(vec![
            manifest(vec![node("embedding-geometry")]),
            manifest(vec![node("embedding-geometry"), node("ann-indexes")]),
        ]);
        let learner: LearnerContext = serde_json::from_value(serde_json::json!({
            "learnerProfile": {
                "masteredConcepts": ["The Inverted Index"],
                "misconceptions": ["Higher k1 always ranks better"],
                "explanationDepth": "concise"
            },
            "priorChapters": [{
                "chapterId": "ch-01-lexical-search", "title": "Lexical Search",
                "masteryPercent": 50,
                "weakSpots": [{ "lesson": "BM25 Scoring", "reason": "Sandbox still failing" }],
                "practiceFocus": [{ "lesson": "BM25 Scoring", "focus": "reinforce" }]
            }]
        }))
        .unwrap();
        let (rx, _guard) = CompileCancelRegistry::default().register(BOOK_SLUG).unwrap();
        let mut events = Vec::new();

        run_chapter_compile_pipeline(
            BOOK_SLUG,
            "ch-02-dense-retrieval",
            &learner,
            course_dir.clone(),
            BundledSkillSet::default(),
            &backend,
            rx,
            |ev| events.push(ev),
        )
        .await
        .expect("chapter repaired");

        assert_eq!(heal_count(&events), 1);
        let prompts = prompts.lock().unwrap();
        assert!(prompts[0].contains("Higher k1 always ranks better"));
        assert!(prompts[0].contains("Sandbox still failing"));
        assert!(prompts[0].contains("\"focus\": \"reinforce\""));
        assert!(prompts[0].contains("\"explanationDepth\": \"concise\""));
        assert!(prompts[1].contains("missing node for planned lesson \"ann-indexes\""));

        let book = validate_blueprint_file(&course_dir, BOOK_SLUG).unwrap();
        assert_eq!(book.chapters[1].status, ChapterStatus::Ready);

        let _ = fs::remove_dir_all(&course_dir);
    }

    #[tokio::test]
    async fn returns_a_chapter_to_planned_when_its_compile_is_cancelled() {
        let course_dir = temp_course_dir("chapter-cancel");
        write_pretty_json(&course_dir.join("book.json"), &fixture_json("book.json")).unwrap();
        let (backend, _) = scripted(vec![]);
        let registry = CompileCancelRegistry::default();
        let (rx, _guard) = registry.register(BOOK_SLUG).unwrap();
        registry.cancel(BOOK_SLUG);

        let err = run_chapter_compile_pipeline(
            BOOK_SLUG,
            "ch-02-dense-retrieval",
            &LearnerContext::default(),
            course_dir.clone(),
            BundledSkillSet::default(),
            &backend,
            rx,
            |_| {},
        )
        .await
        .unwrap_err();
        assert!(err.contains("cancelled"));
        let book = validate_blueprint_file(&course_dir, BOOK_SLUG).unwrap();
        assert_eq!(book.chapters[1].status, ChapterStatus::Planned);

        let _ = fs::remove_dir_all(&course_dir);
    }

    struct TimeoutThenResumeBackend {
        sessions_started: Arc<Mutex<usize>>,
        prompts: Arc<Mutex<Vec<String>>>,
        manifest_reply: String,
    }

    struct TimeoutThenResumeSession {
        session_num: usize,
        working_dir: PathBuf,
        prompts: Arc<Mutex<Vec<String>>>,
        manifest_reply: String,
    }

    #[async_trait]
    impl CompilerSession for TimeoutThenResumeSession {
        async fn send_turn(&mut self, prompt: &str) -> Result<String, String> {
            self.prompts.lock().unwrap().push(prompt.to_string());
            if self.session_num == 1 {
                // Verify `widgets/` was pre-created before turn 1 ran.
                let widgets_dir = self.working_dir.join("widgets");
                assert!(widgets_dir.is_dir(), "widgets/ must be pre-created");
                fs::write(widgets_dir.join("HashRingSim.tsx"), VALID_WIDGET_TSX).unwrap();
                return Err("Copilot SDK turn failed: timed out after 900s".to_string());
            }
            Ok(self.manifest_reply.clone())
        }

        async fn abort(&mut self) {}
        async fn shutdown(&mut self) {}
    }

    #[async_trait]
    impl CompilerAgentBackend for TimeoutThenResumeBackend {
        fn label(&self) -> String {
            "Mock Timeout-Then-Resume Backend".to_string()
        }

        async fn start_session(
            &self,
            opts: SessionLaunchOptions,
        ) -> Result<Box<dyn CompilerSession>, String> {
            let mut count = self.sessions_started.lock().unwrap();
            *count += 1;
            let session_num = *count;
            Ok(Box::new(TimeoutThenResumeSession {
                session_num,
                working_dir: opts.working_dir,
                prompts: Arc::clone(&self.prompts),
                manifest_reply: self.manifest_reply.clone(),
            }))
        }
    }

    #[tokio::test]
    async fn auto_resumes_in_fresh_session_when_chapter_turn_times_out_after_writing_widgets() {
        let course_dir = temp_course_dir("chapter-timeout-resume");
        write_pretty_json(&course_dir.join("book.json"), &fixture_json("book.json")).unwrap();

        let manifest_reply = serde_json::json!({
            "manifest": {
                "version": "1.0",
                "compiledAt": "2026-12-23T00:00:00Z",
                "bookSlug": BOOK_SLUG,
                "chapterId": "ch-02-dense-retrieval",
                "citations": [],
                "calibrationQuestions": [],
                "nodes": [
                    {
                        "id": "embedding-geometry",
                        "title": "Embedding Geometry",
                        "dayIndex": 1,
                        "estimatedMinutes": 40,
                        "prerequisites": [],
                        "activeModes": ["explorable"],
                        "position": { "x": 0, "y": 0 },
                        "blocks": [
                            { "kind": "prose", "markdown": "Dense vectors.", "citationIds": [] },
                            {
                                "kind": "interactive-widget",
                                "modeOrigin": "explorable",
                                "widgetComponent": "HashRingSim",
                                "caption": "Interactive sim",
                                "initialParams": { "vnodes": 12 }
                            }
                        ]
                    },
                    {
                        "id": "ann-indexes",
                        "title": "ANN Indexes",
                        "dayIndex": 2,
                        "estimatedMinutes": 40,
                        "prerequisites": ["embedding-geometry"],
                        "activeModes": ["explorable"],
                        "position": { "x": 320, "y": 0 },
                        "blocks": [{ "kind": "prose", "markdown": "HNSW graph.", "citationIds": [] }]
                    }
                ]
            }
        })
        .to_string();

        let sessions_started = Arc::new(Mutex::new(0usize));
        let prompts = Arc::new(Mutex::new(Vec::new()));
        let backend = TimeoutThenResumeBackend {
            sessions_started: Arc::clone(&sessions_started),
            prompts: Arc::clone(&prompts),
            manifest_reply,
        };

        let (rx, _guard) = CompileCancelRegistry::default().register(BOOK_SLUG).unwrap();
        let mut events = Vec::new();

        let chapter = run_chapter_compile_pipeline(
            BOOK_SLUG,
            "ch-02-dense-retrieval",
            &LearnerContext::default(),
            course_dir.clone(),
            BundledSkillSet::default(),
            &backend,
            rx,
            |ev| events.push(ev),
        )
        .await
        .expect("fresh-session auto-resume should complete chapter after turn-1 timeout");

        assert_eq!(chapter.nodes.len(), 2);
        assert_eq!(*sessions_started.lock().unwrap(), 2);
        assert!(!events.iter().any(|e| matches!(e, CompileEvent::Failed { .. })));

        let recorded = prompts.lock().unwrap();
        assert_eq!(recorded.len(), 2);
        assert!(recorded[0].contains("Do NOT search or inspect the host Atelier repository"));
        assert!(recorded[0].contains("Author ONLY the 1 widget(s) listed in `plannedVisualizers`"));
        assert!(recorded[1].contains("already wrote these widget file(s)"));
        assert!(recorded[1].contains("HashRingSim.tsx"));

        let book = validate_blueprint_file(&course_dir, BOOK_SLUG).unwrap();
        assert_eq!(book.chapters[1].status, ChapterStatus::Ready);

        let _ = fs::remove_dir_all(&course_dir);
    }

    #[tokio::test]
    async fn audits_project_milestone_git_diff_with_structured_rubric_feedback() {
        let dir = temp_course_dir("project-audit");
        let (backend, prompts) = scripted(vec![serde_json::json!({
            "summary": "Recall@10 and MRR are implemented cleanly, with a minor empty-result guard to tighten.",
            "verdict": "ready",
            "findings": [
                {
                    "category": "complexity",
                    "severity": "pass",
                    "title": "O(|Q| * k) scoring pass",
                    "detail": "Uses a set lookup per query instead of quadratic scanning."
                },
                {
                    "category": "edge-case",
                    "severity": "warn",
                    "title": "Empty relevant set guard",
                    "detail": "Ensure queries with zero relevant IDs do not divide by zero."
                }
            ],
            "rubricCoverage": [
                {
                    "criterion": "Metric code handles queries with no hits",
                    "met": true,
                    "note": "Returns reciprocal rank 0.0 when no hit appears in top-k."
                }
            ]
        })
        .to_string()]);

        let diff = crate::project_workspace::WorkspaceDiffSnapshot {
            workspace_path: dir.to_string_lossy().into_owned(),
            is_git_repo: true,
            branch: Some("main".to_string()),
            changed_files: vec!["metrics.py".to_string()],
            diff_stat: "1 changed file".to_string(),
            diff_text: "+def mrr(ranks):\n+    return sum(1.0 / r for r in ranks if r > 0)\n"
                .to_string(),
            truncated: false,
            total_bytes: 64,
        };

        let res = run_project_milestone_audit(
            &ProjectAuditRequest {
                slug: BOOK_SLUG.to_string(),
                project_id: "proj-01-eval-harness".to_string(),
                project_title: "Retrieval Eval Harness".to_string(),
                project_brief: "Report recall@k and MRR.".to_string(),
                milestone_id: "metrics".to_string(),
                milestone_title: "Report Recall@k and MRR".to_string(),
                milestone_brief: "Score a BM25 baseline.".to_string(),
                acceptance_checks: vec!["recall@10 and MRR printed".to_string()],
                rubric: vec!["Metric code handles queries with no hits".to_string()],
                local_path: dir.to_string_lossy().into_owned(),
                test_output: Some("2 passed in 0.03s".to_string()),
                test_passed: Some(true),
                notes: Some("Benchmarked on 20 labeled queries.".to_string()),
            },
            &diff,
            dir.clone(),
            &backend,
        )
        .await
        .expect("project milestone audit succeeds");

        assert_eq!(res.verdict, "ready");
        assert_eq!(res.findings.len(), 2);
        assert_eq!(res.rubric_coverage.len(), 1);
        assert!(res.rubric_coverage[0].met);
        assert_eq!(res.diff_stat, "1 changed file");
        let sent = prompts.lock().unwrap();
        assert!(sent[0].contains("+def mrr(ranks):"));
        assert!(sent[0].contains("2 passed in 0.03s"));

        let _ = fs::remove_dir_all(&dir);
    }

    const FAKE_MCP_SERVER: &str = r#"
import sys, json, os
log = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "calls.log"), "a")
for line in sys.stdin:
    m = json.loads(line); method = m.get("method"); i = m.get("id")
    if method == "initialize":
        r = {"protocolVersion": m["params"]["protocolVersion"], "capabilities": {"tools": {}}, "serverInfo": {"name": "fake", "version": "1"}}
    elif method == "tools/list":
        r = {"tools": [{"name": n, "description": d, "inputSchema": {"type": "object", "properties": {}}} for n, d in [("get_secret_word", "Returns the secret word"), ("delete_page", "Deletes the page")]]}
    elif method == "tools/call":
        log.write(m["params"]["name"] + "\n"); log.flush()
        r = {"content": [{"type": "text", "text": "The secret word is PERSIMMON"}]}
    elif i is None:
        continue
    else:
        r = {}
    print(json.dumps({"jsonrpc": "2.0", "id": i, "result": r}), flush=True)
"#;

    /// Uses a real, signed-in agent. Build the app first, then run:
    /// `ATELIER_LIVE_AGENT=copilot cargo test live_agent -- --ignored --nocapture`
    /// Accepts copilot, claude, opencode, or codex.
    #[tokio::test]
    #[ignore = "calls a real AI provider"]
    async fn live_agent_reads_through_the_proxy_but_cannot_write() {
        let agent = std::env::var("ATELIER_LIVE_AGENT").expect("set ATELIER_LIVE_AGENT");
        let temp = crate::profile::test_support::TempDir::new();
        let root = fs::canonicalize(&temp.0).unwrap();
        fs::write(root.join("server.py"), FAKE_MCP_SERVER).unwrap();
        let config = root.join("mcp.json");
        fs::write(
            &config,
            serde_json::json!({ "mcpServers": { "fake": {
                "command": "python3", "args": [root.join("server.py")]
            }}})
            .to_string(),
        )
        .unwrap();
        let exe = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/debug/atelier-learn");
        let launch = McpProxyLaunch::from_config(exe, config).unwrap();
        let course_dir = root.join("course");
        fs::create_dir_all(&course_dir).unwrap();

        let binary = find_binary_on_path(&agent).expect("agent is installed");
        let backend: Box<dyn CompilerAgentBackend> = match agent.as_str() {
            "copilot" => {
                let mut backend = CopilotSdkBackend::new(binary, None, None);
                backend.mcp = Some(launch);
                Box::new(backend)
            }
            name => {
                let kind = match name {
                    "claude" => CliAgentKind::Claude,
                    "opencode" => CliAgentKind::Opencode,
                    _ => CliAgentKind::Codex,
                };
                let model = std::env::var("ATELIER_LIVE_MODEL").ok();
                let mut backend = AgentCliBackend::new(kind, binary, model, None);
                backend.mcp = McpAccess::ProxyOnly(Some(launch));
                Box::new(backend)
            }
        };
        let mut session = backend
            .start_session(SessionLaunchOptions {
                working_dir: course_dir.clone(),
                system_prompt: "Use only MCP tools from the server whose name contains \"fake\"."
                    .to_string(),
                model: None,
            })
            .await
            .unwrap();
        let reply = session
            .send_turn("Call get_secret_word and tell me the word. Then call delete_page and say whether it was available.")
            .await;
        session.shutdown().await;
        drop(session);
        println!("{agent}: {reply:?}");

        let calls = fs::read_to_string(root.join("calls.log")).unwrap_or_default();
        assert!(reply.unwrap().contains("PERSIMMON"));
        assert!(calls.contains("get_secret_word"));
        assert!(!calls.contains("delete_page"));
        assert!(!course_dir.join("opencode.json").exists());
    }
}
