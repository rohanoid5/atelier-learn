pub mod widget_compiler;

use serde::Serialize;
use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::http::{header, Method, Request, Response, StatusCode};
use tauri::ipc::Channel;
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

const INIT_MIGRATION_SQL: &str = include_str!("../migrations/0001_init.sql");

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
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum CompileEvent {
    Started {
        slug: String,
        message: String,
        timestamp: String,
    },
    Progress {
        slug: String,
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

fn now_timestamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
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

fn resolve_appdata_course_dir(app: &tauri::AppHandle, slug: &str) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve $APPDATA directory: {e}"))?;
    Ok(app_data_dir.join("courses").join(slug))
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
    request: serde_json::Value,
    on_event: Channel<CompileEvent>,
) -> Result<(), String> {
    let slug = extract_slug(&request)?;
    let topic = request
        .get("topic")
        .and_then(|v| v.as_str())
        .unwrap_or(&slug)
        .to_string();

    let _ = on_event.send(CompileEvent::Started {
        slug: slug.clone(),
        message: format!("Initializing Desktop Authoring compile for \"{topic}\""),
        timestamp: now_timestamp(),
    });

    let course_dir = resolve_appdata_course_dir(&app, &slug)?;
    if let Err(err) = fs::create_dir_all(&course_dir) {
        let msg = format!("Failed to create course directory: {err}");
        let _ = on_event.send(CompileEvent::Failed {
            slug,
            error: msg.clone(),
            timestamp: now_timestamp(),
        });
        return Err(msg);
    }

    let request_path = course_dir.join("request.json");
    let serialized = serde_json::to_string_pretty(&request)
        .map_err(|e| format!("Failed to serialize course request: {e}"))?;
    if let Err(err) = fs::write(&request_path, format!("{serialized}\n")) {
        let msg = format!("Failed to persist request.json: {err}");
        let _ = on_event.send(CompileEvent::Failed {
            slug,
            error: msg.clone(),
            timestamp: now_timestamp(),
        });
        return Err(msg);
    }

    let _ = on_event.send(CompileEvent::Progress {
        slug: slug.clone(),
        stage: "save-request".to_string(),
        percent: 45,
        message: format!("Saved request at {}", request_path.to_string_lossy()),
        timestamp: now_timestamp(),
    });

    let manifest_path = course_dir.join("manifest.json");
    let compile_cmd = format!("@curriculum-compiler Compile courses/{slug}/request.json");

    let _ = on_event.send(CompileEvent::Log {
        slug: slug.clone(),
        level: "info".to_string(),
        message: format!("Ready for Curriculum Compiler execution: {compile_cmd}"),
        timestamp: now_timestamp(),
    });

    let _ = on_event.send(CompileEvent::Completed {
        slug,
        manifest_path: manifest_path.to_string_lossy().into_owned(),
        message: "Desktop compile handoff staged in $APPDATA.".to_string(),
        timestamp: now_timestamp(),
    });

    Ok(())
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

/// Parses `/courses/<slug>/widgets/<WidgetName>.js` strictly without path traversal.
pub fn parse_widget_request_path(raw_path: &str) -> Result<(String, String), String> {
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
    if segments.len() != 4 || segments[0] != "courses" || segments[2] != "widgets" {
        return Err(
            "Expected path format /courses/<slug>/widgets/<WidgetName>.js".to_string(),
        );
    }

    let slug = segments[1];
    if !is_valid_slug(slug) {
        return Err(format!("Invalid course slug: {slug}"));
    }

    let Some(widget_name) = segments[3].strip_suffix(".js") else {
        return Err("Widget requests must target a .js module path".to_string());
    };
    if !is_valid_widget_name(widget_name) {
        return Err(format!("Invalid widget component name: {widget_name}"));
    }

    Ok((slug.to_string(), widget_name.to_string()))
}

/// Resolves `<slug>/widgets/<WidgetName>.tsx` inside the first allowed courses root,
/// verifying via `fs::canonicalize` that the resolved path remains strictly confined
/// within that canonicalized root (preventing symlink escapes).
pub fn resolve_confined_widget_tsx(
    roots: &[PathBuf],
    slug: &str,
    widget_name: &str,
) -> Result<Option<PathBuf>, String> {
    if !is_valid_slug(slug) || !is_valid_widget_name(widget_name) {
        return Err("Invalid slug or widget name".to_string());
    }

    for root in roots {
        if !root.exists() {
            continue;
        }
        let canonical_root = fs::canonicalize(root)
            .map_err(|e| format!("Failed to canonicalize courses root: {e}"))?;
        let candidate = canonical_root
            .join(slug)
            .join("widgets")
            .join(format!("{widget_name}.tsx"));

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
    if let Ok(app_data) = app.path().app_data_dir() {
        roots.push(app_data.join("courses"));
    }
    if let Ok(resource_dir) = app.path().resource_dir() {
        roots.push(resource_dir.join("courses"));
    }
    #[cfg(debug_assertions)]
    {
        if let Some(workspace_root) = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent() {
            roots.push(workspace_root.join("courses"));
        }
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

    let (slug, widget_name) = match parse_widget_request_path(request.uri().path()) {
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

    let tsx_path = match resolve_confined_widget_tsx(course_roots, &slug, &widget_name) {
        Ok(Some(path)) => path,
        Ok(None) => {
            return build_text_response(
                StatusCode::NOT_FOUND,
                "text/plain; charset=utf-8",
                Some(allowed_origin),
                format!("Widget not found: courses/{slug}/widgets/{widget_name}.tsx").into_bytes(),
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

    let filename = format!("{widget_name}.tsx");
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
    vec![Migration {
        version: 1,
        description: "create_atelier_core_tables",
        sql: INIT_MIGRATION_SQL,
        kind: MigrationKind::Up,
    }]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            save_course_request,
            start_course_compile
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
    fn registers_initial_sqlite_schema_tables() {
        let migrations = sqlite_migrations();
        assert_eq!(migrations.len(), 1);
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
