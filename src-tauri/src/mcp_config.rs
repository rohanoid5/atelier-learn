use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::vault::find_binary_on_path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfigEntry {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct McpConfigFile {
    #[serde(default)]
    pub mcp_servers: BTreeMap<String, McpServerConfigEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerSummary {
    pub id: String,
    pub command: String,
    pub args: Vec<String>,
    pub env_keys: Vec<String>,
    pub missing_env_vars: Vec<String>,
    pub transport: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remote_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_path: Option<String>,
    pub policy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerInput {
    pub id: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpProbeResult {
    pub id: String,
    pub status: String, // "ready" | "auth-required" | "missing-env" | "missing-path" | "missing-binary" | "unreachable"
    pub detail: String,
    pub command_found: bool,
    pub missing_env_vars: Vec<String>,
}

pub fn is_valid_mcp_server_id(id: &str) -> bool {
    let mut chars = id.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    first.is_ascii_alphanumeric()
        && id.len() <= 64
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn extract_env_placeholders(env: &BTreeMap<String, String>) -> Vec<String> {
    let mut missing = Vec::new();
    for val in env.values() {
        let trimmed = val.trim();
        if let Some(inner) = trimmed.strip_prefix("${").and_then(|s| s.strip_suffix('}')) {
            let var_name = inner.trim();
            if !var_name.is_empty()
                && std::env::var(var_name)
                    .ok()
                    .filter(|v| !v.trim().is_empty())
                    .is_none()
            {
                missing.push(var_name.to_string());
            }
        }
    }
    missing
}

fn detect_remote_url(args: &[String]) -> Option<String> {
    args.iter()
        .find(|a| a.starts_with("http://") || a.starts_with("https://"))
        .cloned()
}

fn detect_local_path(args: &[String]) -> Option<String> {
    args.iter()
        .find(|a| a.starts_with("./") || a.starts_with("../") || a.starts_with('/'))
        .cloned()
}

fn summarize_entry(id: &str, entry: &McpServerConfigEntry) -> McpServerSummary {
    let remote_url = detect_remote_url(&entry.args);
    let local_path = detect_local_path(&entry.args);
    let transport = if remote_url.is_some() {
        "remote-sse".to_string()
    } else {
        "stdio".to_string()
    };
    McpServerSummary {
        id: id.to_string(),
        command: entry.command.clone(),
        args: entry.args.clone(),
        env_keys: entry.env.keys().cloned().collect(),
        missing_env_vars: extract_env_placeholders(&entry.env),
        transport,
        remote_url,
        local_path,
        policy: "read-only".to_string(),
    }
}

pub fn read_mcp_config_file(path: &Path) -> Result<McpConfigFile, String> {
    if !path.is_file() {
        return Ok(McpConfigFile::default());
    }
    let text = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    serde_json::from_str::<McpConfigFile>(&text)
        .map_err(|e| format!("Invalid JSON in {}: {e}", path.display()))
}

pub fn write_mcp_config_file(path: &Path, cfg: &McpConfigFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
    }
    let serialized = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Failed to serialize MCP config: {e}"))?;
    fs::write(path, format!("{serialized}\n"))
        .map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

pub fn list_mcp_servers_from_path(path: &Path) -> Result<Vec<McpServerSummary>, String> {
    let cfg = read_mcp_config_file(path)?;
    Ok(cfg
        .mcp_servers
        .iter()
        .map(|(id, entry)| summarize_entry(id, entry))
        .collect())
}

pub fn save_mcp_server_to_path(
    path: &Path,
    input: McpServerInput,
) -> Result<McpServerSummary, String> {
    let id = input.id.trim().to_string();
    if !is_valid_mcp_server_id(&id) {
        return Err(format!(
            "Invalid MCP server ID \"{id}\" (use letters, digits, hyphens, or underscores)."
        ));
    }
    let command = input.command.trim().to_string();
    if command.is_empty() {
        return Err("MCP server command cannot be empty.".to_string());
    }

    let mut cfg = read_mcp_config_file(path)?;
    let entry = McpServerConfigEntry {
        command,
        args: input
            .args
            .into_iter()
            .map(|a| a.trim().to_string())
            .filter(|a| !a.is_empty())
            .collect(),
        env: input.env,
    };
    let summary = summarize_entry(&id, &entry);
    cfg.mcp_servers.insert(id, entry);
    write_mcp_config_file(path, &cfg)?;
    Ok(summary)
}

pub fn remove_mcp_server_from_path(path: &Path, id: &str) -> Result<bool, String> {
    let mut cfg = read_mcp_config_file(path)?;
    let removed = cfg.mcp_servers.remove(id).is_some();
    if removed {
        write_mcp_config_file(path, &cfg)?;
    }
    Ok(removed)
}

pub async fn probe_mcp_server_from_path(
    path: &Path,
    workspace_dir: &Path,
    id: &str,
) -> Result<McpProbeResult, String> {
    let cfg = read_mcp_config_file(path)?;
    let entry = cfg
        .mcp_servers
        .get(id)
        .ok_or_else(|| format!("MCP server \"{id}\" is not configured."))?;

    let command_found = Path::new(&entry.command).is_file()
        || find_binary_on_path(&entry.command).is_some();
    let missing_env_vars = extract_env_placeholders(&entry.env);

    if !command_found {
        return Ok(McpProbeResult {
            id: id.to_string(),
            status: "missing-binary".to_string(),
            detail: format!("Executable `{}` was not found on PATH.", entry.command),
            command_found: false,
            missing_env_vars,
        });
    }

    if !missing_env_vars.is_empty() {
        return Ok(McpProbeResult {
            id: id.to_string(),
            status: "missing-env".to_string(),
            detail: format!(
                "Set required read-only environment variable(s): {}",
                missing_env_vars.join(", ")
            ),
            command_found: true,
            missing_env_vars,
        });
    }

    if let Some(local_raw) = detect_local_path(&entry.args) {
        let resolved: PathBuf = if Path::new(&local_raw).is_absolute() {
            PathBuf::from(&local_raw)
        } else {
            workspace_dir.join(&local_raw)
        };
        if !resolved.exists() {
            return Ok(McpProbeResult {
                id: id.to_string(),
                status: "missing-path".to_string(),
                detail: format!(
                    "Local source path `{local_raw}` does not exist yet ({}).",
                    resolved.display()
                ),
                command_found: true,
                missing_env_vars,
            });
        }
        return Ok(McpProbeResult {
            id: id.to_string(),
            status: "ready".to_string(),
            detail: format!(
                "Executable `{}` and local path `{local_raw}` verified.",
                entry.command
            ),
            command_found: true,
            missing_env_vars,
        });
    }

    if let Some(remote_url) = detect_remote_url(&entry.args) {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(5))
            .build()
            .map_err(|e| format!("Failed to initialize HTTP probe client: {e}"))?;

        match client.head(&remote_url).send().await {
            Ok(res) => {
                let code = res.status().as_u16();
                if code == 401 || code == 403 {
                    return Ok(McpProbeResult {
                        id: id.to_string(),
                        status: "auth-required".to_string(),
                        detail: format!(
                            "Remote endpoint reachable (HTTP {code}); OAuth/token sign-in required on connect."
                        ),
                        command_found: true,
                        missing_env_vars,
                    });
                }
                return Ok(McpProbeResult {
                    id: id.to_string(),
                    status: "ready".to_string(),
                    detail: format!("Remote endpoint reachable (HTTP {code})."),
                    command_found: true,
                    missing_env_vars,
                });
            }
            Err(err) => {
                return Ok(McpProbeResult {
                    id: id.to_string(),
                    status: "unreachable".to_string(),
                    detail: format!("Could not reach {remote_url}: {err}"),
                    command_found: true,
                    missing_env_vars,
                });
            }
        }
    }

    Ok(McpProbeResult {
        id: id.to_string(),
        status: "ready".to_string(),
        detail: format!("Executable `{}` found on PATH; ready for read-only MCP stdio.", entry.command),
        command_found: true,
        missing_env_vars,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_saves_and_removes_mcp_servers() {
        let temp = std::env::temp_dir().join(format!(
            "atelier-mcp-config-test-{}.json",
            std::process::id()
        ));
        let _ = fs::remove_file(&temp);

        let saved = save_mcp_server_to_path(
            &temp,
            McpServerInput {
                id: "context7".to_string(),
                command: "npx".to_string(),
                args: vec!["-y".to_string(), "@upstash/context7-mcp@latest".to_string()],
                env: BTreeMap::new(),
            },
        )
        .expect("save server");
        assert_eq!(saved.id, "context7");
        assert_eq!(saved.transport, "stdio");
        assert_eq!(saved.policy, "read-only");

        let listed = list_mcp_servers_from_path(&temp).expect("list servers");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "context7");

        assert!(remove_mcp_server_from_path(&temp, "context7").expect("remove"));
        assert!(list_mcp_servers_from_path(&temp).expect("list").is_empty());

        let _ = fs::remove_file(&temp);
    }
}
