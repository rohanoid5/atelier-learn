pub mod atelier_archive;
pub mod books;
pub mod compiler;
pub mod flags;
pub mod manifest_schema;
pub mod mcp_config;
pub mod mcp_proxy;
pub mod onboarding;
pub mod profile;
pub mod project_workspace;
pub mod static_exporter;
pub mod vault;
pub mod widget_compiler;

use atelier_archive::{
    export_atelier_archive_with_roots, import_atelier_archive_into_root, ArchiveExportReport,
    ArchiveImportReport,
};
use compiler::{
    list_available_models, load_bundled_skills, now_timestamp, probe_copilot_sdk_auth,
    resolve_active_backend, run_blueprint_compile_pipeline, run_chapter_compile_pipeline,
    run_course_compile_pipeline, run_teach_back_turn, run_node_tutor_turn,
    run_project_milestone_audit, run_provider_test, BundledSkillSet, CompileCancelRegistry, CompileEvent,
    CompilerAgentBackend, TeachBackTurnRequest, TeachBackTurnResponse, LearnerContext,
    ListModelsRequest, McpPolicy, NodeTutorRequest, NodeTutorResponse, ProjectAuditRequest,
    ProjectAuditResponse, ProviderModelOption, ProviderTestResult,
};
use flags::{
    clear_overrides, load_flag_state, release_channel, resolve_flag, set_labs_opt_in,
    set_override, FlagState, ReleaseChannel,
};
use onboarding::{clear_onboarding, load_onboarding, save_onboarding, OnboardingState};
use profile::{
    active_profile, profile_root, reset_sandbox, save_active_profile, Profile,
    SANDBOX_DATABASE_URL,
};
use project_workspace::{
    collect_workspace_diff, inspect_project_workspace, run_allowlisted_project_tests,
    scaffold_project_workspace, ProjectTestEvent, ProjectTestRunResult, RunProjectTestsRequest,
    ScaffoldWorkspaceRequest, ScaffoldWorkspaceResult, WorkspaceDiffSnapshot, WorkspaceInspection,
};
use manifest_schema::{
    is_valid_book_entity_id, BookBlueprint, ChapterManifest, CourseFormat, CourseRequest,
};
use mcp_proxy::McpProxyLaunch;
use mcp_config::{
    list_mcp_servers_from_path, probe_mcp_server_from_path, remove_mcp_server_from_path,
    save_mcp_server_to_path, McpProbeResult, McpServerInput, McpServerSummary,
};
use serde::Serialize;
use static_exporter::{
    export_static_site_with_roots, open_preview_in_system_browser, resolve_player_template_dir,
    ExportReport, ExportSiteOptions, PreviewServerInfo, StaticPreviewServerState,
};
use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use tauri::http::{header, Method, Request, Response, StatusCode};
use tauri::ipc::Channel;
use tauri::{Manager, State};
use tauri_plugin_sql::{Migration, MigrationKind};
use vault::{
    build_provider_status_with_copilot, delete_provider_secret, find_binary_on_path,
    has_provider_config, probe_copilot_auth_status, save_provider_settings_and_secret,
    simulate_provider_status, trigger_copilot_oauth, CopilotAuthStatus, CopilotOAuthResult,
    OsKeyringStore, ProviderStatusResponse, SaveProviderInput, SecretStore, KEYCHAIN_ACCOUNTS,
};

const INIT_MIGRATION_SQL: &str = include_str!("../migrations/0001_init.sql");
const BOOKS_MIGRATION_SQL: &str = include_str!("../migrations/0002_books.sql");
const PROJECT_WORKSPACES_MIGRATION_SQL: &str =
    include_str!("../migrations/0003_project_workspaces.sql");

const PRODUCTION_WEBVIEW_ORIGINS: &[&str] = &[
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
];

#[cfg(debug_assertions)]
const DEV_WEBVIEW_ORIGINS: &[&str] = &["http://localhost:5173", "http://127.0.0.1:5173"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRequestResponse {
    pub status: String,
    pub path: String,
    pub compile_command: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopCourseSummary {
    pub slug: String,
    pub has_request: bool,
    pub has_manifest: bool,
    pub has_book: bool,
    pub widget_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub topic: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferred_studio: Option<String>,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request: Option<serde_json::Value>,
}

fn format_system_time_iso(time: std::time::SystemTime) -> String {
    let secs = time
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Zero-padded epoch seconds sort lexicographically alongside ISO timestamps
    // when converted to a stable UTC-like key, or compute exact YYYY-MM-DDTHH:MM:SSZ.
    let days = (secs / 86_400) as i64;
    let sod = secs % 86_400;
    let hour = sod / 3600;
    let min = (sod % 3600) / 60;
    let sec = sod % 60;
    // Civil date from Unix days (Howard Hinnant's algorithm)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { y + 1 } else { y };
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}Z")
}

/// Scans `$APPDATA/courses/` for both compiled courses (`manifest.json`) and
/// saved/in-progress drafts (`request.json` and any authored `widgets/*.tsx`).
pub fn scan_courses_directory(courses_root: &std::path::Path) -> Vec<DesktopCourseSummary> {
    let Ok(entries) = fs::read_dir(courses_root) else {
        return Vec::new();
    };
    let mut results = Vec::new();

    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let slug = entry.file_name().to_string_lossy().into_owned();
        if !is_valid_slug(&slug) {
            continue;
        }

        let request_path = dir.join("request.json");
        let manifest_path = dir.join("manifest.json");
        let has_request = request_path.is_file();
        let has_manifest = manifest_path.is_file();
        let book_path = dir.join("book.json");
        let has_book = book_path.is_file();

        let widgets_dir = dir.join("widgets");
        let mut widget_count = 0usize;
        let mut latest_mtime = entry
            .metadata()
            .and_then(|m| m.modified())
            .unwrap_or(std::time::UNIX_EPOCH);

        if let Ok(meta) = fs::metadata(&request_path) {
            if let Ok(m) = meta.modified() {
                if m > latest_mtime {
                    latest_mtime = m;
                }
            }
        }
        if let Ok(meta) = fs::metadata(&manifest_path) {
            if let Ok(m) = meta.modified() {
                if m > latest_mtime {
                    latest_mtime = m;
                }
            }
        }
        if let Ok(m) = fs::metadata(&book_path).and_then(|meta| meta.modified()) {
            latest_mtime = latest_mtime.max(m);
        }
        if let Ok(widget_entries) = fs::read_dir(&widgets_dir) {
            for w in widget_entries.flatten() {
                let p = w.path();
                if p.is_file() && p.extension().and_then(|s| s.to_str()) == Some("tsx") {
                    widget_count += 1;
                    if let Ok(m) = w.metadata().and_then(|md| md.modified()) {
                        if m > latest_mtime {
                            latest_mtime = m;
                        }
                    }
                }
            }
        }

        if !has_request && !has_manifest && !has_book && widget_count == 0 {
            continue;
        }

        let parsed_request: Option<serde_json::Value> = fs::read_to_string(&request_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok());
        let parsed_manifest: Option<serde_json::Value> = fs::read_to_string(&manifest_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok());

        let topic = parsed_manifest
            .as_ref()
            .and_then(|m| m.pointer("/request/topic"))
            .and_then(|v| v.as_str())
            .or_else(|| {
                parsed_request
                    .as_ref()
                    .and_then(|r| r.get("topic"))
                    .and_then(|v| v.as_str())
            })
            .map(ToString::to_string);

        let preferred_studio = parsed_manifest
            .as_ref()
            .and_then(|m| m.pointer("/request/preferredStudio"))
            .and_then(|v| v.as_str())
            .or_else(|| {
                parsed_request
                    .as_ref()
                    .and_then(|r| r.get("preferredStudio"))
                    .and_then(|v| v.as_str())
            })
            .map(ToString::to_string);

        let updated_at = parsed_manifest
            .as_ref()
            .and_then(|m| m.get("compiledAt"))
            .and_then(|v| v.as_str())
            .map(ToString::to_string)
            .unwrap_or_else(|| format_system_time_iso(latest_mtime));

        results.push(DesktopCourseSummary {
            slug,
            has_request,
            has_manifest,
            has_book,
            widget_count,
            topic,
            preferred_studio,
            updated_at,
            request: parsed_request,
        });
    }

    results.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    results
}

/// Reads `$APPDATA/courses/<slug>/manifest.json` with strict canonicalization confinement.
pub fn read_confined_course_manifest(
    courses_root: &std::path::Path,
    slug: &str,
) -> Result<Option<serde_json::Value>, String> {
    if !is_valid_slug(slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }
    if !courses_root.exists() {
        return Ok(None);
    }
    let canonical_root = fs::canonicalize(courses_root)
        .map_err(|e| format!("Failed to canonicalize courses root: {e}"))?;
    let candidate = canonical_root.join(slug).join("manifest.json");
    match fs::symlink_metadata(&candidate) {
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(format!("Failed to inspect manifest path: {err}")),
        Ok(_) => {}
    }
    let canonical_file = fs::canonicalize(&candidate)
        .map_err(|e| format!("Failed to canonicalize manifest path: {e}"))?;
    if !canonical_file.starts_with(&canonical_root) {
        return Err("Manifest path escapes confined courses directory".to_string());
    }
    let raw = fs::read_to_string(&canonical_file)
        .map_err(|e| format!("Failed to read manifest.json: {e}"))?;
    let parsed: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| format!("Invalid manifest.json JSON: {e}"))?;
    Ok(Some(parsed))
}

fn is_valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn extract_slug(request: &serde_json::Value) -> Result<String, String> {
    let slug = request
        .get("slug")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Course request is missing a valid string slug".to_string())?;
    if !is_valid_slug(slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }
    Ok(slug.to_string())
}

const DEBUG_BUILD: bool = cfg!(debug_assertions);

/// Holds profile and flag settings, which stay put when the sandbox is active.
fn resolve_real_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve $APPDATA directory: {e}"))
}

fn current_profile(app: &tauri::AppHandle) -> Profile {
    resolve_real_data_dir(app)
        .map(|root| active_profile(&root, DEBUG_BUILD))
        .unwrap_or_default()
}

/// Data directory of the active profile. Everything the learner owns lives under it.
fn resolve_app_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let root = resolve_real_data_dir(app)?;
    let profile = active_profile(&root, DEBUG_BUILD);
    Ok(profile_root(&root, profile))
}

fn secret_store(app: &tauri::AppHandle) -> OsKeyringStore {
    OsKeyringStore::for_profile(current_profile(app))
}

fn flag_value(app: &tauri::AppHandle, key: &str) -> String {
    let state = resolve_real_data_dir(app)
        .map(|root| load_flag_state(&root, DEBUG_BUILD))
        .unwrap_or_default();
    resolve_flag(key, release_channel(), &state).unwrap_or_default()
}

fn compile_mcp_policy(app: &tauri::AppHandle) -> Option<McpPolicy> {
    let variant = flag_value(app, "mcp-sources");
    if variant != "tested" && variant != "all" {
        return None;
    }
    let launch = std::env::current_exe().ok().and_then(|exe| {
        let (config_path, _) = resolve_mcp_config_location(app).ok()?;
        McpProxyLaunch::from_config(exe, config_path)
    });
    Some(McpPolicy {
        launch,
        include_untested_agents: variant == "all",
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppBootstrap {
    pub channel: ReleaseChannel,
    pub debug_build: bool,
    pub profile: Profile,
    pub flags: FlagState,
    pub onboarding: Option<OnboardingState>,
    /// The profile already has a provider or courses, so this is not a first run.
    pub has_existing_setup: bool,
}

#[tauri::command]
fn get_app_bootstrap(app: tauri::AppHandle) -> Result<AppBootstrap, String> {
    let real_root = resolve_real_data_dir(&app)?;
    let data_dir = resolve_app_data_dir(&app)?;
    Ok(AppBootstrap {
        channel: release_channel(),
        debug_build: DEBUG_BUILD,
        profile: current_profile(&app),
        flags: load_flag_state(&real_root, DEBUG_BUILD),
        onboarding: load_onboarding(&data_dir),
        has_existing_setup: has_provider_config(&data_dir)
            || !scan_courses_directory(&data_dir.join("courses")).is_empty(),
    })
}

#[tauri::command]
fn save_onboarding_state(app: tauri::AppHandle, state: OnboardingState) -> Result<(), String> {
    save_onboarding(&resolve_app_data_dir(&app)?, &state)
}

#[tauri::command]
fn set_labs_flag(app: tauri::AppHandle, key: String, enabled: bool) -> Result<FlagState, String> {
    set_labs_opt_in(&resolve_real_data_dir(&app)?, &key, enabled)
}

fn require_debug_build() -> Result<(), String> {
    if DEBUG_BUILD {
        Ok(())
    } else {
        Err("Debug tools are only available in debug builds.".to_string())
    }
}

#[tauri::command]
fn reset_onboarding_state(app: tauri::AppHandle) -> Result<(), String> {
    require_debug_build()?;
    clear_onboarding(&resolve_app_data_dir(&app)?)
}

#[tauri::command]
fn set_flag_override(
    app: tauri::AppHandle,
    key: String,
    variant: Option<String>,
) -> Result<FlagState, String> {
    require_debug_build()?;
    set_override(&resolve_real_data_dir(&app)?, &key, variant.as_deref())
}

#[tauri::command]
fn clear_flag_overrides(app: tauri::AppHandle) -> Result<FlagState, String> {
    require_debug_build()?;
    clear_overrides(&resolve_real_data_dir(&app)?)
}

/// A running compile keeps writing to the profile it started in, so switching waits for it.
fn require_idle_compiler(registry: &CompileCancelRegistry) -> Result<(), String> {
    if registry.has_active() {
        return Err("A course is compiling. Wait for it to finish or cancel it first.".to_string());
    }
    Ok(())
}

#[tauri::command]
fn reset_dev_sandbox(
    app: tauri::AppHandle,
    cancel_registry: State<'_, CompileCancelRegistry>,
) -> Result<(), String> {
    require_debug_build()?;
    require_idle_compiler(&cancel_registry)?;
    reset_sandbox(&resolve_real_data_dir(&app)?)?;
    // SQLite lives under the config directory, which is a separate folder on Linux.
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve the config directory: {e}"))?;
    fs::create_dir_all(profile_root(&config_dir, Profile::Sandbox))
        .map_err(|e| format!("Failed to create the sandbox database folder: {e}"))?;
    let store = OsKeyringStore::for_profile(Profile::Sandbox);
    for account in KEYCHAIN_ACCOUNTS {
        store.delete_secret(account)?;
    }
    Ok(())
}

#[tauri::command]
fn set_dev_profile(
    app: tauri::AppHandle,
    cancel_registry: State<'_, CompileCancelRegistry>,
    profile: Profile,
) -> Result<(), String> {
    require_debug_build()?;
    require_idle_compiler(&cancel_registry)?;
    save_active_profile(&resolve_real_data_dir(&app)?, profile)
}

fn resolve_appdata_course_dir(app: &tauri::AppHandle, slug: &str) -> Result<PathBuf, String> {
    Ok(resolve_app_data_dir(app)?.join("courses").join(slug))
}

fn collect_skill_roots(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        roots.push(resource_dir.join("skills"));
    }
    #[cfg(debug_assertions)]
    {
        if let Some(workspace_root) = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent() {
            roots.push(workspace_root.join(".agents").join("skills"));
        }
    }
    roots
}

#[tauri::command]
async fn save_course_request(
    app: tauri::AppHandle,
    request: serde_json::Value,
    overwrite: bool,
) -> Result<SaveRequestResponse, String> {
    let slug = extract_slug(&request)?;
    let course_dir = resolve_appdata_course_dir(&app, &slug)?;
    let request_path = course_dir.join("request.json");
    let compile_command = format!("@curriculum-compiler Compile courses/{slug}/request.json");

    if !overwrite && request_path.exists() {
        return Ok(SaveRequestResponse {
            status: "conflict".to_string(),
            path: request_path.to_string_lossy().into_owned(),
            compile_command,
        });
    }

    fs::create_dir_all(&course_dir)
        .map_err(|e| format!("Failed to create course directory: {e}"))?;
    let serialized = serde_json::to_string_pretty(&request)
        .map_err(|e| format!("Failed to serialize course request: {e}"))?;
    fs::write(&request_path, format!("{serialized}\n"))
        .map_err(|e| format!("Failed to write request.json: {e}"))?;

    Ok(SaveRequestResponse {
        status: "saved".to_string(),
        path: request_path.to_string_lossy().into_owned(),
        compile_command,
    })
}

#[tauri::command]
async fn start_course_compile(
    app: tauri::AppHandle,
    cancel_registry: State<'_, CompileCancelRegistry>,
    request: CourseRequest,
    on_event: Channel<CompileEvent>,
) -> Result<(), String> {
    if request.format == CourseFormat::Book {
        return Err("Interactive Books compile one chapter at a time".to_string());
    }
    let setup = prepare_compile(&app, &request.slug, &on_event)?;
    let (cancel_rx, _cancel_guard) = cancel_registry.register(&request.slug)?;
    run_course_compile_pipeline(
        request,
        setup.course_dir,
        setup.skills,
        setup.backend.as_ref(),
        cancel_rx,
        |ev| {
            let _ = on_event.send(ev);
        },
    )
    .await
    .map(|_| ())
}

struct CompileSetup {
    course_dir: PathBuf,
    skills: BundledSkillSet,
    backend: Box<dyn CompilerAgentBackend>,
}

fn prepare_compile(
    app: &tauri::AppHandle,
    slug: &str,
    on_event: &Channel<CompileEvent>,
) -> Result<CompileSetup, String> {
    if !is_valid_slug(slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }
    let app_data_dir = resolve_app_data_dir(app)?;
    let (_settings, backend) =
        resolve_active_backend(
            &app_data_dir,
            &secret_store(app),
            compile_mcp_policy(app).as_ref(),
        )
        .map_err(|err| {
            let _ = on_event.send(CompileEvent::Failed {
                slug: slug.to_string(),
                error: err.clone(),
                timestamp: now_timestamp(),
            });
            err
        })?;
    Ok(CompileSetup {
        course_dir: app_data_dir.join("courses").join(slug),
        skills: load_bundled_skills(&collect_skill_roots(app)),
        backend,
    })
}

#[tauri::command]
async fn compile_book_blueprint(
    app: tauri::AppHandle,
    cancel_registry: State<'_, CompileCancelRegistry>,
    request: CourseRequest,
    on_event: Channel<CompileEvent>,
) -> Result<(), String> {
    let setup = prepare_compile(&app, &request.slug, &on_event)?;
    let (cancel_rx, _cancel_guard) = cancel_registry.register(&request.slug)?;
    run_blueprint_compile_pipeline(
        request,
        setup.course_dir,
        setup.skills,
        setup.backend.as_ref(),
        cancel_rx,
        |ev| {
            let _ = on_event.send(ev);
        },
    )
    .await
    .map(|_| ())
}

#[tauri::command]
async fn compile_book_chapter(
    app: tauri::AppHandle,
    cancel_registry: State<'_, CompileCancelRegistry>,
    slug: String,
    chapter_id: String,
    learner_context: LearnerContext,
    on_event: Channel<CompileEvent>,
) -> Result<(), String> {
    let setup = prepare_compile(&app, &slug, &on_event)?;
    let (cancel_rx, _cancel_guard) = cancel_registry.register(&slug)?;
    run_chapter_compile_pipeline(
        &slug,
        &chapter_id,
        &learner_context,
        setup.course_dir,
        setup.skills,
        setup.backend.as_ref(),
        cancel_rx,
        |ev| {
            let _ = on_event.send(ev);
        },
    )
    .await
    .map(|_| ())
}

#[tauri::command]
async fn read_appdata_book(
    app: tauri::AppHandle,
    slug: String,
) -> Result<Option<BookBlueprint>, String> {
    if !is_valid_slug(&slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }
    books::read_book(&resolve_app_data_dir(&app)?.join("courses"), &slug)
}

#[tauri::command]
async fn read_appdata_chapter(
    app: tauri::AppHandle,
    slug: String,
    chapter_id: String,
) -> Result<Option<ChapterManifest>, String> {
    if !is_valid_slug(&slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }
    books::read_chapter(
        &resolve_app_data_dir(&app)?.join("courses"),
        &slug,
        &chapter_id,
    )
}

#[tauri::command]
async fn save_book_blueprint(
    app: tauri::AppHandle,
    book: BookBlueprint,
) -> Result<BookBlueprint, String> {
    books::save_blueprint(&resolve_app_data_dir(&app)?.join("courses"), book)
}

#[tauri::command]
async fn cancel_course_compile(
    cancel_registry: State<'_, CompileCancelRegistry>,
    slug: String,
) -> Result<bool, String> {
    if !is_valid_slug(&slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }
    Ok(cancel_registry.cancel(&slug))
}

async fn resolve_live_copilot_status(store: &dyn SecretStore) -> CopilotAuthStatus {
    if let Some(copilot_bin) = find_binary_on_path("copilot") {
        let token = store.get_secret("github-copilot:oauth").ok().flatten();
        if let Some((is_auth, login, msg)) =
            probe_copilot_sdk_auth(&copilot_bin, token.as_deref()).await
        {
            let status_message = match msg.filter(|s| {
                let trimmed = s.trim();
                !trimmed.is_empty() && login.as_deref() != Some(trimmed)
            }) {
                Some(m) => m,
                None if is_auth => match &login {
                    Some(user) => {
                        format!("Signed in to GitHub Copilot SDK as @{user} (stdio subprocess ready).")
                    }
                    None => "Signed in to GitHub Copilot SDK (stdio subprocess ready).".to_string(),
                },
                None => "Copilot CLI detected, but not signed in yet. Click Sign in with GitHub OAuth."
                    .to_string(),
            };
            return CopilotAuthStatus {
                cli_found: true,
                cli_path: Some(copilot_bin.to_string_lossy().into_owned()),
                authenticated: is_auth,
                login,
                status_message,
            };
        }
    }
    probe_copilot_auth_status(store)
}

async fn current_provider_status(
    app: &tauri::AppHandle,
    app_data_dir: &std::path::Path,
    store: &dyn SecretStore,
) -> ProviderStatusResponse {
    let copilot = resolve_live_copilot_status(store).await;
    let mut status = build_provider_status_with_copilot(app_data_dir, store, copilot);
    simulate_provider_status(&mut status, &flag_value(app, "debug-provider-state"));
    status
}

/// Checks the saved provider with a real request.
#[tauri::command]
async fn test_ai_provider(app: tauri::AppHandle) -> Result<ProviderTestResult, String> {
    match flag_value(&app, "debug-provider-state").as_str() {
        "none" | "needs-sign-in" => {
            return Err("No working provider (simulated by the debug-provider-state flag).".into())
        }
        "ready" => {
            return Ok(ProviderTestResult {
                provider_label: "Simulated provider".to_string(),
                elapsed_ms: 0,
            })
        }
        _ => {}
    }
    let app_data_dir = resolve_app_data_dir(&app)?;
    // Agents run in this folder, so keep them away from courses and settings.
    let working_dir = app_data_dir.join("provider-test");
    fs::create_dir_all(&working_dir)
        .map_err(|e| format!("Failed to prepare the connection test: {e}"))?;
    let (_settings, backend) =
        resolve_active_backend(&app_data_dir, &secret_store(&app), None)?;
    run_provider_test(working_dir, backend.as_ref()).await
}

#[tauri::command]
async fn get_ai_provider_status(app: tauri::AppHandle) -> Result<ProviderStatusResponse, String> {
    let app_data_dir = resolve_app_data_dir(&app)?;
    let store = secret_store(&app);
    Ok(current_provider_status(&app, &app_data_dir, &store).await)
}

#[tauri::command]
async fn save_ai_provider_config(
    app: tauri::AppHandle,
    input: SaveProviderInput,
) -> Result<ProviderStatusResponse, String> {
    let app_data_dir = resolve_app_data_dir(&app)?;
    let store = secret_store(&app);
    save_provider_settings_and_secret(&app_data_dir, &store, &input)?;
    Ok(current_provider_status(&app, &app_data_dir, &store).await)
}

#[tauri::command]
async fn delete_ai_provider_secret(
    app: tauri::AppHandle,
    account: String,
) -> Result<ProviderStatusResponse, String> {
    let app_data_dir = resolve_app_data_dir(&app)?;
    let store = secret_store(&app);
    delete_provider_secret(&store, &account)?;
    Ok(current_provider_status(&app, &app_data_dir, &store).await)
}

#[tauri::command]
async fn trigger_copilot_oauth_signin(
    app: tauri::AppHandle,
) -> Result<CopilotOAuthResult, String> {
    let store = secret_store(&app);
    let live = resolve_live_copilot_status(&store).await;
    if live.authenticated {
        return Ok(CopilotOAuthResult {
            started: false,
            authenticated: true,
            login: live.login,
            message: live.status_message,
            command_hint: None,
        });
    }
    Ok(trigger_copilot_oauth(&store))
}

#[tauri::command]
async fn list_ai_provider_models(
    app: tauri::AppHandle,
    request: ListModelsRequest,
) -> Result<Vec<ProviderModelOption>, String> {
    let store = secret_store(&app);
    list_available_models(&request, &store).await
}

#[tauri::command]
async fn list_appdata_courses(app: tauri::AppHandle) -> Result<Vec<DesktopCourseSummary>, String> {
    let courses_root = resolve_app_data_dir(&app)?.join("courses");
    Ok(scan_courses_directory(&courses_root))
}

#[tauri::command]
async fn read_appdata_course_manifest(
    app: tauri::AppHandle,
    slug: String,
) -> Result<Option<serde_json::Value>, String> {
    let courses_root = resolve_app_data_dir(&app)?.join("courses");
    read_confined_course_manifest(&courses_root, &slug)
}

fn collect_player_template_roots(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    // Dev builds read the freshly built template. The copy next to the binary is only
    // refreshed when Cargo reruns the build script, so it can be out of date.
    #[cfg(debug_assertions)]
    {
        roots.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join("player-template"),
        );
    }
    if let Ok(resource_dir) = app.path().resource_dir() {
        roots.push(resource_dir.join("player-template"));
        roots.push(resource_dir.join("resources").join("player-template"));
    }
    roots
}

#[tauri::command]
async fn export_static_site(
    app: tauri::AppHandle,
    options: ExportSiteOptions,
) -> Result<ExportReport, String> {
    let template_roots = collect_player_template_roots(&app);
    let template_dir = resolve_player_template_dir(&template_roots)?;
    let course_roots = collect_course_roots(&app);
    export_static_site_with_roots(&options, &template_dir, &course_roots)
}

#[tauri::command]
async fn start_static_preview_server(
    preview_state: State<'_, StaticPreviewServerState>,
    root_dir: PathBuf,
) -> Result<PreviewServerInfo, String> {
    preview_state.start(root_dir)
}

#[tauri::command]
async fn stop_static_preview_server(
    preview_state: State<'_, StaticPreviewServerState>,
) -> Result<bool, String> {
    preview_state.stop()
}

#[tauri::command]
async fn open_static_preview_in_browser(
    preview_state: State<'_, StaticPreviewServerState>,
) -> Result<String, String> {
    let Some(info) = preview_state.current() else {
        return Err("No local static preview server is currently running.".to_string());
    };
    open_preview_in_system_browser(&info.url)?;
    Ok(info.url)
}

#[tauri::command]
async fn export_atelier_archive(
    app: tauri::AppHandle,
    slug: String,
    output_path: PathBuf,
) -> Result<ArchiveExportReport, String> {
    let course_roots = collect_course_roots(&app);
    export_atelier_archive_with_roots(&slug, &output_path, &course_roots)
}

#[tauri::command]
async fn import_atelier_archive(
    app: tauri::AppHandle,
    archive_path: PathBuf,
    overwrite: bool,
) -> Result<ArchiveImportReport, String> {
    let target_courses_root = resolve_app_data_dir(&app)?.join("courses");
    import_atelier_archive_into_root(&archive_path, &target_courses_root, overwrite)
}

fn resolve_mcp_config_location(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    #[cfg(debug_assertions)]
    if current_profile(app) == Profile::Real {
        if let Some(workspace_root) = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent() {
            let workspace_mcp = workspace_root.join(".mcp.json");
            if workspace_mcp.is_file() {
                return Ok((workspace_mcp, workspace_root.to_path_buf()));
            }
        }
    }
    let app_data_dir = resolve_app_data_dir(app)?;
    Ok((app_data_dir.join("mcp.json"), app_data_dir))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFileUpdate {
    pub path: String,
    pub modified_at: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateCourseResult {
    pub slug: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadLocalSourceResult {
    pub relative_path: String,
    pub bytes_written: usize,
}

fn sanitize_local_filename(raw: &str) -> Option<String> {
    let base = std::path::Path::new(raw.trim())
        .file_name()?
        .to_string_lossy();
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
                c
            } else {
                '-'
            }
        })
        .collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." || cleaned.starts_with('.') {
        return None;
    }
    Some(cleaned.chars().take(120).collect())
}

fn scan_modified_files_sync(
    target: &std::path::Path,
    base_root: &std::path::Path,
    compiled_at_iso: &str,
    out: &mut Vec<LocalFileUpdate>,
    depth: usize,
) {
    if depth > 4 || out.len() >= 25 {
        return;
    }
    let Ok(meta) = fs::metadata(target) else {
        return;
    };
    if meta.is_file() {
        if let Ok(mtime) = meta.modified() {
            let mod_iso = format_system_time_iso(mtime);
            if mod_iso.as_str() > compiled_at_iso {
                let rel = target
                    .strip_prefix(base_root)
                    .unwrap_or(target)
                    .to_string_lossy()
                    .into_owned();
                out.push(LocalFileUpdate {
                    path: rel,
                    modified_at: mod_iso,
                    size_bytes: meta.len(),
                });
            }
        }
        return;
    }
    if meta.is_dir() {
        if let Ok(entries) = fs::read_dir(target) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') || name == "node_modules" {
                    continue;
                }
                scan_modified_files_sync(
                    &entry.path(),
                    base_root,
                    compiled_at_iso,
                    out,
                    depth + 1,
                );
            }
        }
    }
}

#[tauri::command]
fn check_course_local_freshness(
    app: tauri::AppHandle,
    slug: String,
    compiled_at: String,
    local_paths: Vec<String>,
) -> Result<Vec<LocalFileUpdate>, String> {
    if !is_valid_slug(&slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }
    let (_, base_root) = resolve_mcp_config_location(&app)?;
    let canonical_root = fs::canonicalize(&base_root).unwrap_or(base_root);
    let mut updates = Vec::new();
    for raw in local_paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let candidate = canonical_root.join(trimmed);
        let Ok(resolved) = fs::canonicalize(&candidate) else {
            continue;
        };
        if !resolved.starts_with(&canonical_root) {
            continue;
        }
        scan_modified_files_sync(&resolved, &canonical_root, &compiled_at, &mut updates, 0);
    }
    Ok(updates)
}

#[tauri::command]
fn delete_appdata_course(app: tauri::AppHandle, slug: String) -> Result<bool, String> {
    if !is_valid_slug(&slug) {
        return Err(format!("Unsafe or invalid course slug: {slug}"));
    }
    let courses_root = resolve_app_data_dir(&app)?.join("courses");
    let target = courses_root.join(&slug);
    if !target.exists() {
        return Ok(false);
    }
    fs::remove_dir_all(&target).map_err(|e| format!("Failed to delete course \"{slug}\": {e}"))?;
    Ok(true)
}

#[tauri::command]
fn duplicate_appdata_course(
    app: tauri::AppHandle,
    source_slug: String,
    target_slug: String,
    target_topic: Option<String>,
) -> Result<DuplicateCourseResult, String> {
    if !is_valid_slug(&source_slug) || !is_valid_slug(&target_slug) {
        return Err("Invalid source or target course slug.".to_string());
    }
    let courses_root = resolve_app_data_dir(&app)?.join("courses");
    let target_dir = courses_root.join(&target_slug);
    if target_dir.exists() {
        return Err(format!("Course \"{target_slug}\" already exists."));
    }

    let roots = collect_course_roots(&app);
    let mut base_request: Option<serde_json::Value> = None;
    for root in roots {
        let req_path = root.join(&source_slug).join("request.json");
        if req_path.is_file() {
            if let Ok(text) = fs::read_to_string(&req_path) {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) {
                    base_request = Some(val);
                    break;
                }
            }
        }
        let manifest_path = root.join(&source_slug).join("manifest.json");
        if manifest_path.is_file() {
            if let Ok(text) = fs::read_to_string(&manifest_path) {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) {
                    if let Some(req) = val.get("request").cloned() {
                        base_request = Some(req);
                        break;
                    }
                }
            }
        }
    }

    let mut req_val = base_request.ok_or_else(|| {
        format!("Course \"{source_slug}\" has no request.json or manifest.json.")
    })?;
    let Some(obj) = req_val.as_object_mut() else {
        return Err("Source course request is not a JSON object.".to_string());
    };
    obj.insert("slug".to_string(), serde_json::json!(target_slug));
    let next_topic = target_topic
        .as_deref()
        .map(str::trim)
        .filter(|s| s.len() >= 3)
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            let orig = obj
                .get("topic")
                .and_then(|v| v.as_str())
                .unwrap_or(&source_slug);
            format!("{orig} (Copy)")
        });
    obj.insert("topic".to_string(), serde_json::json!(next_topic));

    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create target course dir: {e}"))?;
    let serialized = serde_json::to_string_pretty(&req_val)
        .map_err(|e| format!("Failed to serialize duplicated request: {e}"))?;
    fs::write(target_dir.join("request.json"), format!("{serialized}\n"))
        .map_err(|e| format!("Failed to write duplicated request.json: {e}"))?;

    Ok(DuplicateCourseResult {
        slug: target_slug.clone(),
        path: format!("courses/{target_slug}/request.json"),
    })
}

#[tauri::command]
fn save_local_source_file(
    app: tauri::AppHandle,
    filename: String,
    content: String,
) -> Result<UploadLocalSourceResult, String> {
    let safe_name = sanitize_local_filename(&filename)
        .ok_or_else(|| "Invalid filename for local source upload.".to_string())?;
    let (_, base_root) = resolve_mcp_config_location(&app)?;
    let local_dir = base_root.join("local-sources");
    fs::create_dir_all(&local_dir)
        .map_err(|e| format!("Failed to create local-sources directory: {e}"))?;
    let target = local_dir.join(&safe_name);
    let bytes = content.as_bytes();
    fs::write(&target, bytes)
        .map_err(|e| format!("Failed to write local source file: {e}"))?;
    Ok(UploadLocalSourceResult {
        relative_path: format!("./local-sources/{safe_name}"),
        bytes_written: bytes.len(),
    })
}

#[tauri::command]
fn list_mcp_servers(app: tauri::AppHandle) -> Result<Vec<McpServerSummary>, String> {
    let (mcp_path, _) = resolve_mcp_config_location(&app)?;
    list_mcp_servers_from_path(&mcp_path)
}

#[tauri::command]
fn save_mcp_server(
    app: tauri::AppHandle,
    server: McpServerInput,
) -> Result<McpServerSummary, String> {
    let (mcp_path, _) = resolve_mcp_config_location(&app)?;
    save_mcp_server_to_path(&mcp_path, server)
}

#[tauri::command]
fn remove_mcp_server(app: tauri::AppHandle, id: String) -> Result<bool, String> {
    let (mcp_path, _) = resolve_mcp_config_location(&app)?;
    remove_mcp_server_from_path(&mcp_path, &id)
}

#[tauri::command]
async fn probe_mcp_server(app: tauri::AppHandle, id: String) -> Result<McpProbeResult, String> {
    let (mcp_path, workspace_dir) = resolve_mcp_config_location(&app)?;
    probe_mcp_server_from_path(&mcp_path, &workspace_dir, &id).await
}

#[tauri::command]
async fn send_teach_back_turn(
    app: tauri::AppHandle,
    request: TeachBackTurnRequest,
) -> Result<TeachBackTurnResponse, String> {
    if !is_valid_slug(&request.slug) {
        return Err(format!("Unsafe or invalid course slug: {}", request.slug));
    }
    let app_data_dir = resolve_app_data_dir(&app)?;
    let course_dir = app_data_dir.join("courses").join(&request.slug);
    let _ = fs::create_dir_all(&course_dir);
    let store = secret_store(&app);
    let (_settings, backend) = resolve_active_backend(&app_data_dir, &store, None)?;
    run_teach_back_turn(&request, course_dir, backend.as_ref()).await
}

#[tauri::command]
async fn ask_node_tutor(
    app: tauri::AppHandle,
    request: NodeTutorRequest,
) -> Result<NodeTutorResponse, String> {
    if !is_valid_slug(&request.slug) {
        return Err(format!("Unsafe or invalid course slug: {}", request.slug));
    }
    let app_data_dir = resolve_app_data_dir(&app)?;
    let course_dir = app_data_dir.join("courses").join(&request.slug);
    let _ = fs::create_dir_all(&course_dir);
    let store = secret_store(&app);
    let (_settings, backend) = resolve_active_backend(&app_data_dir, &store, None)?;
    run_node_tutor_turn(&request, course_dir, backend.as_ref()).await
}

#[tauri::command]
fn inspect_project_workspace_dir(local_path: String) -> Result<WorkspaceInspection, String> {
    inspect_project_workspace(&local_path)
}

#[tauri::command]
fn scaffold_project_workspace_files(
    request: ScaffoldWorkspaceRequest,
) -> Result<ScaffoldWorkspaceResult, String> {
    scaffold_project_workspace(&request)
}

#[tauri::command]
async fn run_project_workspace_tests(
    request: RunProjectTestsRequest,
    on_event: Channel<ProjectTestEvent>,
) -> Result<ProjectTestRunResult, String> {
    run_allowlisted_project_tests(&request, |event| {
        let _ = on_event.send(event);
    })
    .await
}

#[tauri::command]
fn collect_project_workspace_diff(local_path: String) -> Result<WorkspaceDiffSnapshot, String> {
    collect_workspace_diff(&local_path)
}

#[tauri::command]
async fn audit_project_milestone(
    app: tauri::AppHandle,
    request: ProjectAuditRequest,
) -> Result<ProjectAuditResponse, String> {
    if !is_valid_slug(&request.slug) {
        return Err(format!("Unsafe or invalid course slug: {}", request.slug));
    }
    let diff = collect_workspace_diff(&request.local_path)?;
    let app_data_dir = resolve_app_data_dir(&app)?;
    let course_dir = app_data_dir.join("courses").join(&request.slug);
    let _ = fs::create_dir_all(&course_dir);
    let store = secret_store(&app);
    let (_settings, backend) = resolve_active_backend(&app_data_dir, &store, None)?;
    run_project_milestone_audit(&request, &diff, course_dir, backend.as_ref()).await
}

fn is_valid_widget_name(name: &str) -> bool {
    let mut bytes = name.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    first.is_ascii_alphabetic()
        && bytes.all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Validates an incoming `Origin` header via exact string matching against the
/// allowed Tauri webview origins (never prefix/wildcard matching).
pub fn validate_webview_origin(origin: Option<&str>) -> Option<&'static str> {
    let candidate = origin?;
    for &allowed in PRODUCTION_WEBVIEW_ORIGINS {
        if candidate == allowed {
            return Some(allowed);
        }
    }
    #[cfg(debug_assertions)]
    {
        for &allowed in DEV_WEBVIEW_ORIGINS {
            if candidate == allowed {
                return Some(allowed);
            }
        }
    }
    None
}

fn is_valid_atelier_host(host: Option<&str>) -> bool {
    matches!(host, Some("localhost") | Some("atelier.localhost"))
}

/// A widget module inside a sprint course, or inside one chapter of a book.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WidgetRequest {
    pub slug: String,
    pub chapter_id: Option<String>,
    pub widget_name: String,
}

impl WidgetRequest {
    /// Path of the TSX source relative to a courses root.
    fn source_path(&self) -> PathBuf {
        let mut path = PathBuf::from(&self.slug);
        if let Some(chapter_id) = &self.chapter_id {
            path.push("chapters");
            path.push(chapter_id);
        }
        path.join("widgets").join(format!("{}.tsx", self.widget_name))
    }
}

/// Strictly parses `/courses/<slug>/widgets/<WidgetName>.js` or
/// `/courses/<slug>/chapters/<chapterId>/widgets/<WidgetName>.js`.
pub fn parse_widget_request_path(raw_path: &str) -> Result<WidgetRequest, String> {
    let lower = raw_path.to_ascii_lowercase();
    if raw_path.contains("..")
        || raw_path.contains('\\')
        || raw_path.contains('\0')
        || lower.contains("%2e")
        || lower.contains("%2f")
        || lower.contains("%5c")
    {
        return Err("Path traversal or encoded separator rejected".to_string());
    }

    let trimmed = raw_path.strip_prefix('/').unwrap_or(raw_path);
    let segments: Vec<&str> = trimmed.split('/').collect();
    let (slug, chapter_id, file) = match segments.as_slice() {
        ["courses", slug, "widgets", file] => (*slug, None, *file),
        ["courses", slug, "chapters", chapter_id, "widgets", file] => {
            (*slug, Some(*chapter_id), *file)
        }
        _ => {
            return Err(
                "Expected path format /courses/<slug>/[chapters/<chapterId>/]widgets/<WidgetName>.js"
                    .to_string(),
            )
        }
    };

    if !is_valid_slug(slug) {
        return Err(format!("Invalid course slug: {slug}"));
    }
    if let Some(id) = chapter_id.filter(|id| !is_valid_book_entity_id(id)) {
        return Err(format!("Invalid chapter id: {id}"));
    }
    let Some(widget_name) = file.strip_suffix(".js") else {
        return Err("Widget requests must target a .js module path".to_string());
    };
    if !is_valid_widget_name(widget_name) {
        return Err(format!("Invalid widget component name: {widget_name}"));
    }

    Ok(WidgetRequest {
        slug: slug.to_string(),
        chapter_id: chapter_id.map(ToString::to_string),
        widget_name: widget_name.to_string(),
    })
}

/// Resolves the widget TSX source inside the first allowed courses root,
/// verifying via `fs::canonicalize` that the resolved path remains strictly confined
/// within that canonicalized root (preventing symlink escapes).
pub fn resolve_confined_widget_tsx(
    roots: &[PathBuf],
    widget: &WidgetRequest,
) -> Result<Option<PathBuf>, String> {

    for root in roots {
        if !root.exists() {
            continue;
        }
        let canonical_root = fs::canonicalize(root)
            .map_err(|e| format!("Failed to canonicalize courses root: {e}"))?;
        let candidate = canonical_root.join(widget.source_path());

        match fs::symlink_metadata(&candidate) {
            Err(err) if err.kind() == ErrorKind::NotFound => continue,
            Err(err) => {
                return Err(format!("Failed to inspect widget path: {err}"));
            }
            Ok(_) => {}
        }

        let canonical_file = fs::canonicalize(&candidate)
            .map_err(|e| format!("Failed to canonicalize widget path: {e}"))?;
        if !canonical_file.starts_with(&canonical_root) {
            return Err("Widget path escapes confined courses directory".to_string());
        }
        if !canonical_file.is_file() {
            return Err("Widget path is not a regular file".to_string());
        }
        return Ok(Some(canonical_file));
    }

    Ok(None)
}

fn build_text_response(
    status: StatusCode,
    content_type: &str,
    allowed_origin: Option<&str>,
    body: Vec<u8>,
) -> Response<Vec<u8>> {
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, "no-store")
        .header("X-Content-Type-Options", "nosniff")
        .header(header::VARY, "Origin");

    if let Some(origin) = allowed_origin {
        builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }

    builder
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn collect_course_roots(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(app_data) = resolve_app_data_dir(app) {
        roots.push(app_data.join("courses"));
    }
    // Before the bundled copy, which is only refreshed when Cargo reruns the build script.
    #[cfg(debug_assertions)]
    {
        if let Some(workspace_root) = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent() {
            roots.push(workspace_root.join("courses"));
        }
    }
    if let Ok(resource_dir) = app.path().resource_dir() {
        roots.push(resource_dir.join("courses"));
    }
    roots
}

/// Handles `atelier://localhost/courses/<slug>/widgets/<WidgetName>.js` requests
/// with strict exact-origin validation, canonicalized path confinement, and on-the-fly
/// Rust `oxc` TSX-to-ESM compilation.
pub fn handle_atelier_protocol_request_with_roots(
    request: &Request<Vec<u8>>,
    course_roots: &[PathBuf],
) -> Response<Vec<u8>> {
    let raw_origin = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok());

    let Some(allowed_origin) = validate_webview_origin(raw_origin) else {
        return build_text_response(
            StatusCode::FORBIDDEN,
            "text/plain; charset=utf-8",
            None,
            b"Forbidden: untrusted or missing Origin header".to_vec(),
        );
    };

    if !is_valid_atelier_host(request.uri().host()) {
        return build_text_response(
            StatusCode::FORBIDDEN,
            "text/plain; charset=utf-8",
            Some(allowed_origin),
            b"Forbidden: invalid atelier:// host".to_vec(),
        );
    }

    if request.method() == Method::OPTIONS {
        return Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, OPTIONS")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Content-Type")
            .header(header::VARY, "Origin")
            .body(Vec::new())
            .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    if request.method() != Method::GET {
        return build_text_response(
            StatusCode::METHOD_NOT_ALLOWED,
            "text/plain; charset=utf-8",
            Some(allowed_origin),
            b"Method Not Allowed".to_vec(),
        );
    }

    let widget = match parse_widget_request_path(request.uri().path()) {
        Ok(parsed) => parsed,
        Err(msg) => {
            return build_text_response(
                StatusCode::FORBIDDEN,
                "text/plain; charset=utf-8",
                Some(allowed_origin),
                msg.into_bytes(),
            );
        }
    };

    let tsx_path = match resolve_confined_widget_tsx(course_roots, &widget) {
        Ok(Some(path)) => path,
        Ok(None) => {
            return build_text_response(
                StatusCode::NOT_FOUND,
                "text/plain; charset=utf-8",
                Some(allowed_origin),
                format!("Widget not found: courses/{}", widget.source_path().display()).into_bytes(),
            );
        }
        Err(msg) => {
            return build_text_response(
                StatusCode::FORBIDDEN,
                "text/plain; charset=utf-8",
                Some(allowed_origin),
                msg.into_bytes(),
            );
        }
    };

    let source_tsx = match fs::read_to_string(&tsx_path) {
        Ok(src) => src,
        Err(err) => {
            return build_text_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "text/plain; charset=utf-8",
                Some(allowed_origin),
                format!("Failed to read widget source: {err}").into_bytes(),
            );
        }
    };

    let filename = format!("{}.tsx", widget.widget_name);
    match widget_compiler::compile_tsx_widget(&source_tsx, &filename) {
        Ok(esm_js) => build_text_response(
            StatusCode::OK,
            "text/javascript; charset=utf-8",
            Some(allowed_origin),
            esm_js.into_bytes(),
        ),
        Err(diagnostics) => {
            let payload = serde_json::json!({
                "error": "Widget compilation failed",
                "diagnostics": diagnostics,
            });
            build_text_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "application/json; charset=utf-8",
                Some(allowed_origin),
                payload.to_string().into_bytes(),
            )
        }
    }
}

fn sqlite_migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "create_atelier_core_tables",
            sql: INIT_MIGRATION_SQL,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_book_progress",
            sql: BOOKS_MIGRATION_SQL,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "add_project_workspaces_to_book_progress",
            sql: PROJECT_WORKSPACES_MIGRATION_SQL,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "persist_lesson_evidence",
            sql: include_str!("../migrations/0004_lesson_evidence.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(CompileCancelRegistry::default())
        .manage(StaticPreviewServerState::default())
        .register_asynchronous_uri_scheme_protocol("atelier", |ctx, request, responder| {
            let app_handle = ctx.app_handle().clone();
            std::thread::spawn(move || {
                let roots = collect_course_roots(&app_handle);
                let response = handle_atelier_protocol_request_with_roots(&request, &roots);
                responder.respond(response);
            });
        })
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:atelier.db", sqlite_migrations())
                .add_migrations(SANDBOX_DATABASE_URL, sqlite_migrations())
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            save_course_request,
            start_course_compile,
            cancel_course_compile,
            compile_book_blueprint,
            compile_book_chapter,
            read_appdata_book,
            read_appdata_chapter,
            save_book_blueprint,
            get_app_bootstrap,
            save_onboarding_state,
            reset_onboarding_state,
            set_labs_flag,
            set_flag_override,
            clear_flag_overrides,
            reset_dev_sandbox,
            set_dev_profile,
            get_ai_provider_status,
            test_ai_provider,
            save_ai_provider_config,
            delete_ai_provider_secret,
            trigger_copilot_oauth_signin,
            list_ai_provider_models,
            list_appdata_courses,
            read_appdata_course_manifest,
            send_teach_back_turn,
            ask_node_tutor,
            inspect_project_workspace_dir,
            scaffold_project_workspace_files,
            run_project_workspace_tests,
            collect_project_workspace_diff,
            audit_project_milestone,
            export_static_site,
            start_static_preview_server,
            stop_static_preview_server,
            open_static_preview_in_browser,
            export_atelier_archive,
            import_atelier_archive,
            list_mcp_servers,
            save_mcp_server,
            remove_mcp_server,
            probe_mcp_server,
            check_course_local_freshness,
            delete_appdata_course,
            duplicate_appdata_course,
            save_local_source_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Atelier Learn desktop shell");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempDirGuard {
        path: PathBuf,
    }

    impl TempDirGuard {
        fn new(prefix: &str) -> Self {
            let id = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "atelier-learn-{prefix}-{}-{id}",
                std::process::id()
            ));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).expect("create temp test dir");
            Self { path }
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn validates_course_slugs_strictly() {
        assert!(is_valid_slug("kafka-internals-101"));
        assert!(!is_valid_slug(""));
        assert!(!is_valid_slug("../escape"));
        assert!(!is_valid_slug("UpperCase"));
        assert!(!is_valid_slug("nested/path"));
    }

    #[test]
    fn scans_appdata_courses_and_reads_confined_manifests() {
        let temp = TempDirGuard::new("appdata-scan");
        let courses_root = temp.path.join("courses");

        // 1. In-progress draft with request.json + 2 authored widgets (no manifest.json yet)
        let draft_dir = courses_root.join("consistent-hashing");
        fs::create_dir_all(draft_dir.join("widgets")).unwrap();
        fs::write(
            draft_dir.join("request.json"),
            r#"{"slug":"consistent-hashing","topic":"Consistent Hashing","preferredStudio":"spatial"}"#,
        )
        .unwrap();
        fs::write(draft_dir.join("widgets").join("RingSim.tsx"), "export const RingSim = () => null;").unwrap();
        fs::write(draft_dir.join("widgets").join("VnodeSim.tsx"), "export const VnodeSim = () => null;").unwrap();

        // 2. Compiled course with manifest.json
        let compiled_dir = courses_root.join("raft-consensus");
        fs::create_dir_all(&compiled_dir).unwrap();
        fs::write(
            compiled_dir.join("manifest.json"),
            r#"{"version":"1.0","compiledAt":"2026-12-18T12:00:00Z","request":{"slug":"raft-consensus","topic":"Raft Consensus","preferredStudio":"instrument"}}"#,
        )
        .unwrap();

        let scanned = scan_courses_directory(&courses_root);
        assert_eq!(scanned.len(), 2);

        let draft = scanned
            .iter()
            .find(|c| c.slug == "consistent-hashing")
            .expect("draft course found");
        assert!(draft.has_request);
        assert!(!draft.has_manifest);
        assert_eq!(draft.widget_count, 2);
        assert_eq!(draft.topic.as_deref(), Some("Consistent Hashing"));
        assert_eq!(draft.preferred_studio.as_deref(), Some("spatial"));
        assert!(draft.request.is_some());

        let manifest = read_confined_course_manifest(&courses_root, "raft-consensus")
            .unwrap()
            .expect("manifest read");
        assert_eq!(manifest["version"], "1.0");
        assert!(read_confined_course_manifest(&courses_root, "consistent-hashing")
            .unwrap()
            .is_none());
        assert!(read_confined_course_manifest(&courses_root, "../escape").is_err());
    }

    #[test]
    fn registers_sqlite_schema_migrations_in_order() {
        let migrations = sqlite_migrations();
        assert_eq!(
            migrations.iter().map(|m| m.version).collect::<Vec<_>>(),
            vec![1, 2, 3, 4]
        );
        assert!(migrations[1].sql.contains("CREATE TABLE IF NOT EXISTS book_progress"));
        assert!(migrations[2].sql.contains("project_workspaces_json"));
        let sql = migrations[0].sql;
        assert!(sql.contains("CREATE TABLE IF NOT EXISTS courses"));
        assert!(sql.contains("CREATE TABLE IF NOT EXISTS mastery_progress"));
        assert!(sql.contains("CREATE TABLE IF NOT EXISTS sandbox_drafts"));
        assert!(sql.contains("CREATE TABLE IF NOT EXISTS spaced_reviews"));
    }

    #[test]
    fn enforces_exact_webview_origin_matching() {
        assert_eq!(
            validate_webview_origin(Some("tauri://localhost")),
            Some("tauri://localhost")
        );
        assert_eq!(
            validate_webview_origin(Some("http://tauri.localhost")),
            Some("http://tauri.localhost")
        );
        assert_eq!(
            validate_webview_origin(Some("https://tauri.localhost")),
            Some("https://tauri.localhost")
        );

        assert_eq!(validate_webview_origin(None), None);
        assert_eq!(validate_webview_origin(Some("null")), None);
        assert_eq!(validate_webview_origin(Some("https://evil.example")), None);
        assert_eq!(
            validate_webview_origin(Some("tauri://localhost.evil.example")),
            None
        );
        assert_eq!(
            validate_webview_origin(Some("tauri://localhost/")),
            None
        );
    }

    #[test]
    fn serves_compiled_esm_with_restricted_cors_and_blocks_traversal() {
        let temp = TempDirGuard::new("protocol");
        let appdata_courses = temp.path.join("appdata-courses");
        let widget_dir = appdata_courses.join("demo-course").join("widgets");
        fs::create_dir_all(&widget_dir).expect("create widget dir");
        fs::write(
            widget_dir.join("DemoSim.tsx"),
            r#"
import { SimulationFrame } from "@atelier/ui-primitives";
export function DemoSim({ caption }: { caption: string }) {
  return <SimulationFrame title="Demo" caption={caption}><div>ok</div></SimulationFrame>;
}
"#,
        )
        .expect("write DemoSim.tsx");

        // 1. Valid request from exact Tauri origin -> 200 text/javascript with restricted CORS
        let ok_req = Request::builder()
            .method(Method::GET)
            .uri("atelier://localhost/courses/demo-course/widgets/DemoSim.js")
            .header(header::ORIGIN, "tauri://localhost")
            .body(Vec::new())
            .unwrap();
        let ok_res = handle_atelier_protocol_request_with_roots(
            &ok_req,
            std::slice::from_ref(&appdata_courses),
        );
        assert_eq!(ok_res.status(), StatusCode::OK);
        assert_eq!(
            ok_res
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok()),
            Some("text/javascript; charset=utf-8")
        );
        assert_eq!(
            ok_res
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .and_then(|v| v.to_str().ok()),
            Some("tauri://localhost")
        );
        let body = String::from_utf8(ok_res.into_body()).unwrap();
        assert!(body.contains("react/jsx-runtime"));
        assert!(body.contains("export function DemoSim"));

        // 1b. Chapter widgets resolve under chapters/<chapterId>/widgets/
        let chapter_widgets = appdata_courses.join("demo-course/chapters/ch-01/widgets");
        fs::create_dir_all(&chapter_widgets).unwrap();
        fs::write(
            chapter_widgets.join("ChapterSim.tsx"),
            "export const ChapterSim = () => <i>chapter</i>;",
        )
        .unwrap();
        let chapter_status = |path: &str| {
            let req = Request::builder()
                .method(Method::GET)
                .uri(format!("atelier://localhost/courses/demo-course/{path}"))
                .header(header::ORIGIN, "tauri://localhost")
                .body(Vec::new())
                .unwrap();
            handle_atelier_protocol_request_with_roots(&req, std::slice::from_ref(&appdata_courses))
                .status()
        };
        assert_eq!(
            chapter_status("chapters/ch-01/widgets/ChapterSim.js"),
            StatusCode::OK
        );
        assert_eq!(
            chapter_status("chapters/Ch_01/widgets/ChapterSim.js"),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            chapter_status("widgets/ChapterSim.js"),
            StatusCode::NOT_FOUND
        );

        // 2. Untrusted origin -> 403 without Access-Control-Allow-Origin
        let bad_origin_req = Request::builder()
            .method(Method::GET)
            .uri("atelier://localhost/courses/demo-course/widgets/DemoSim.js")
            .header(header::ORIGIN, "https://attacker.example")
            .body(Vec::new())
            .unwrap();
        let bad_origin_res = handle_atelier_protocol_request_with_roots(
            &bad_origin_req,
            std::slice::from_ref(&appdata_courses),
        );
        assert_eq!(bad_origin_res.status(), StatusCode::FORBIDDEN);
        assert!(bad_origin_res
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none());

        // 3. Path traversal -> 403
        let traversal_req = Request::builder()
            .method(Method::GET)
            .uri("atelier://localhost/courses/../../etc/widgets/passwd.js")
            .header(header::ORIGIN, "tauri://localhost")
            .body(Vec::new())
            .unwrap();
        let traversal_res = handle_atelier_protocol_request_with_roots(
            &traversal_req,
            std::slice::from_ref(&appdata_courses),
        );
        assert_eq!(traversal_res.status(), StatusCode::FORBIDDEN);

        // 4. Missing widget -> 404
        let missing_req = Request::builder()
            .method(Method::GET)
            .uri("atelier://localhost/courses/demo-course/widgets/NoSuchSim.js")
            .header(header::ORIGIN, "tauri://localhost")
            .body(Vec::new())
            .unwrap();
        let missing_res = handle_atelier_protocol_request_with_roots(
            &missing_req,
            std::slice::from_ref(&appdata_courses),
        );
        assert_eq!(missing_res.status(), StatusCode::NOT_FOUND);

        // 5. Widget with unauthorized import -> 422 JSON diagnostics
        fs::write(
            widget_dir.join("EvilSim.tsx"),
            r#"import fs from "fs"; export const EvilSim = () => fs;"#,
        )
        .expect("write EvilSim.tsx");
        let evil_req = Request::builder()
            .method(Method::GET)
            .uri("atelier://localhost/courses/demo-course/widgets/EvilSim.js")
            .header(header::ORIGIN, "tauri://localhost")
            .body(Vec::new())
            .unwrap();
        let evil_res = handle_atelier_protocol_request_with_roots(
            &evil_req,
            std::slice::from_ref(&appdata_courses),
        );
        assert_eq!(evil_res.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let evil_body = String::from_utf8(evil_res.into_body()).unwrap();
        assert!(evil_body.contains("Unauthorized import"));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_escape_outside_courses_root() {
        use std::os::unix::fs::symlink;

        let temp = TempDirGuard::new("symlink");
        let appdata_courses = temp.path.join("courses");
        let widget_dir = appdata_courses.join("demo-course").join("widgets");
        fs::create_dir_all(&widget_dir).expect("create widget dir");

        let outside_secret = temp.path.join("outside-secret.tsx");
        fs::write(&outside_secret, "export const Secret = () => 1;").expect("write secret");
        symlink(&outside_secret, widget_dir.join("EscapeSim.tsx")).expect("create symlink");

        let req = Request::builder()
            .method(Method::GET)
            .uri("atelier://localhost/courses/demo-course/widgets/EscapeSim.js")
            .header(header::ORIGIN, "tauri://localhost")
            .body(Vec::new())
            .unwrap();
        let res = handle_atelier_protocol_request_with_roots(
            &req,
            std::slice::from_ref(&appdata_courses),
        );
        assert_eq!(res.status(), StatusCode::FORBIDDEN);
    }
}
