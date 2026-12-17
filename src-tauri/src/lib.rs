use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::ipc::Channel;
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

const INIT_MIGRATION_SQL: &str = include_str!("../migrations/0001_init.sql");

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
}
