//! Read-only MCP proxy.
//!
//! Agents connect to this process instead of the real MCP server. It hides tools that
//! can write and refuses calls to them, so the read-only rule holds even for agents
//! that run with their own permission checks bypassed.
//!
//! The app binary runs it as `atelier-learn --mcp-readonly-proxy <mcp.json> <server-id>`.

use crate::compiler::is_read_only_mcp_tool;
use crate::mcp_config::{read_mcp_config_file, McpServerConfigEntry};
use crate::vault::{find_binary_on_path, path_with_common_bin_dirs};
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::mpsc;

pub const PROXY_FLAG: &str = "--mcp-readonly-proxy";
/// Prefix for server names handed to agents, so policies can tell them from the user's own.
pub const PROXY_SERVER_PREFIX: &str = "atelier-";

/// How to start proxied servers for one compile.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct McpProxyLaunch {
    pub exe: PathBuf,
    pub config_path: PathBuf,
    pub server_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProxiedServer {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
}

impl McpProxyLaunch {
    /// Leaves out servers that cannot start, so one broken entry does not fail a compile.
    pub fn from_config(exe: PathBuf, config_path: PathBuf) -> Option<Self> {
        let config = read_mcp_config_file(&config_path).ok()?;
        let server_ids: Vec<String> = config
            .mcp_servers
            .iter()
            .filter(|(_, entry)| resolve_command(entry).is_some() && resolve_env(entry).is_ok())
            .map(|(id, _)| id.clone())
            .collect();
        (!server_ids.is_empty()).then_some(Self {
            exe,
            config_path,
            server_ids,
        })
    }

    pub fn servers(&self) -> Vec<ProxiedServer> {
        self.server_ids
            .iter()
            .map(|id| ProxiedServer {
                name: format!("{PROXY_SERVER_PREFIX}{id}"),
                command: self.exe.to_string_lossy().into_owned(),
                args: vec![
                    PROXY_FLAG.to_string(),
                    self.config_path.to_string_lossy().into_owned(),
                    id.clone(),
                ],
            })
            .collect()
    }
}

fn resolve_command(entry: &McpServerConfigEntry) -> Option<PathBuf> {
    let direct = Path::new(&entry.command);
    if direct.is_file() {
        return Some(direct.to_path_buf());
    }
    find_binary_on_path(&entry.command)
}

/// Replaces `${NAME}` values from the environment. `Err` holds the missing name.
fn resolve_env(entry: &McpServerConfigEntry) -> Result<Vec<(String, String)>, String> {
    entry
        .env
        .iter()
        .map(|(key, raw)| {
            let name = raw
                .trim()
                .strip_prefix("${")
                .and_then(|s| s.strip_suffix('}'))
                .map(str::trim);
            match name {
                None => Ok((key.clone(), raw.clone())),
                Some(name) => match std::env::var(name) {
                    Ok(value) if !value.trim().is_empty() => Ok((key.clone(), value)),
                    _ => Err(name.to_string()),
                },
            }
        })
        .collect()
}

/// Tools the server itself marks as writing. A server can only narrow what is allowed:
/// claiming `readOnlyHint: true` never unlocks a tool whose name looks like a write.
#[derive(Default)]
pub struct ReadOnlyFilter {
    declared_writers: Mutex<HashSet<String>>,
}

pub enum ClientAction {
    Forward(Value),
    Reply(Value),
    Ignore,
}

impl ReadOnlyFilter {
    fn allows(&self, tool: &str) -> bool {
        is_read_only_mcp_tool(tool)
            && self
                .declared_writers
                .lock()
                .map(|set| !set.contains(tool))
                .unwrap_or(false)
    }

    pub fn on_client_message(&self, message: Value) -> ClientAction {
        if !message.is_object() {
            return ClientAction::Ignore;
        }
        if message.get("method").and_then(Value::as_str) != Some("tools/call") {
            return ClientAction::Forward(message);
        }
        let tool = message
            .pointer("/params/name")
            .and_then(Value::as_str)
            .unwrap_or("");
        if self.allows(tool) {
            return ClientAction::Forward(message);
        }
        match message.get("id") {
            None => ClientAction::Ignore,
            Some(id) => ClientAction::Reply(json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": {
                    "isError": true,
                    "content": [{
                        "type": "text",
                        "text": format!("Atelier blocked \"{tool}\": course compiles may only read from MCP servers."),
                    }],
                },
            })),
        }
    }

    pub fn on_server_message(&self, mut message: Value) -> Value {
        if let Some(tools) = message
            .pointer_mut("/result/tools")
            .and_then(Value::as_array_mut)
        {
            if let Ok(mut writers) = self.declared_writers.lock() {
                for tool in tools.iter() {
                    let hint = |key: &str| {
                        tool.pointer(&format!("/annotations/{key}"))
                            .and_then(Value::as_bool)
                    };
                    let writes = hint("readOnlyHint") == Some(false)
                        || (hint("destructiveHint") == Some(true)
                            && hint("readOnlyHint") != Some(true));
                    if let (true, Some(name)) =
                        (writes, tool.get("name").and_then(Value::as_str))
                    {
                        writers.insert(name.to_string());
                    }
                }
            }
            tools.retain(|tool| {
                tool.get("name")
                    .and_then(Value::as_str)
                    .is_some_and(|name| self.allows(name))
            });
        }
        message
    }
}

/// Splits JSON-RPC batches so every entry is checked on its own.
fn parse_messages(line: &str) -> Vec<Value> {
    match serde_json::from_str(line) {
        Ok(Value::Array(items)) => items,
        Ok(value) => vec![value],
        Err(_) => Vec::new(),
    }
}

async fn run_proxy(config_path: &Path, server_id: &str) -> Result<(), String> {
    let config = read_mcp_config_file(config_path)?;
    let entry = config
        .mcp_servers
        .get(server_id)
        .ok_or_else(|| format!("MCP server \"{server_id}\" is not configured."))?;
    let command = resolve_command(entry)
        .ok_or_else(|| format!("`{}` was not found on PATH.", entry.command))?;
    let env = resolve_env(entry)
        .map_err(|name| format!("Environment variable {name} is not set."))?;

    let mut child = Command::new(&command)
        .args(&entry.args)
        .envs(env)
        // `npx` starts `node` by name, and apps opened from Finder get a minimal PATH.
        .env("PATH", path_with_common_bin_dirs(command.parent()))
        .current_dir(config_path.parent().unwrap_or(Path::new(".")))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Failed to start \"{server_id}\": {e}"))?;
    let mut server_in = child.stdin.take().ok_or("MCP server has no stdin")?;
    let server_out = child.stdout.take().ok_or("MCP server has no stdout")?;

    let filter = ReadOnlyFilter::default();
    let (reply_tx, mut reply_rx) = mpsc::unbounded_channel::<Value>();

    let from_client = async {
        let mut lines = BufReader::new(tokio::io::stdin()).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            for message in parse_messages(&line) {
                match filter.on_client_message(message) {
                    // Forward the parsed value, never the raw line: duplicate JSON keys
                    // could otherwise show this filter one tool name and the server another.
                    ClientAction::Forward(value) => {
                        if server_in
                            .write_all(format!("{value}\n").as_bytes())
                            .await
                            .is_err()
                            || server_in.flush().await.is_err()
                        {
                            return;
                        }
                    }
                    ClientAction::Reply(value) => {
                        let _ = reply_tx.send(value);
                    }
                    ClientAction::Ignore => {}
                }
            }
        }
    };

    let to_client = async {
        let mut lines = BufReader::new(server_out).lines();
        let mut out = tokio::io::stdout();
        loop {
            let messages = tokio::select! {
                Some(reply) = reply_rx.recv() => vec![reply],
                line = lines.next_line() => match line {
                    Ok(Some(line)) => parse_messages(&line)
                        .into_iter()
                        .map(|m| filter.on_server_message(m))
                        .collect(),
                    _ => return,
                },
            };
            for message in messages {
                if out.write_all(format!("{message}\n").as_bytes()).await.is_err()
                    || out.flush().await.is_err()
                {
                    return;
                }
            }
        }
    };

    tokio::select! {
        _ = from_client => {}
        _ = to_client => {}
    }
    let _ = child.start_kill();
    Ok(())
}

/// Runs the proxy when the process was started for it. Returns the exit code.
pub fn run_if_requested(mut args: impl Iterator<Item = OsString>) -> Option<i32> {
    if args.next()? != PROXY_FLAG {
        return None;
    }
    let (Some(config), Some(id)) = (args.next(), args.next()) else {
        eprintln!("Usage: {PROXY_FLAG} <mcp.json> <server-id>");
        return Some(2);
    };
    let runtime = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(runtime) => runtime,
        Err(e) => {
            eprintln!("Atelier MCP proxy: {e}");
            return Some(1);
        }
    };
    let result = runtime.block_on(run_proxy(Path::new(&config), &id.to_string_lossy()));
    // Reading stdin blocks a worker thread that cannot be cancelled.
    runtime.shutdown_background();
    match result {
        Ok(()) => Some(0),
        Err(e) => {
            eprintln!("Atelier MCP proxy: {e}");
            Some(1)
        }
    }
}

/// OpenCode project config: only Atelier's proxied servers may be used, which also
/// keeps out servers from the user's global OpenCode config.
pub fn opencode_config(launch: Option<&McpProxyLaunch>) -> Value {
    let servers: Map<String, Value> = launch
        .map(McpProxyLaunch::servers)
        .unwrap_or_default()
        .into_iter()
        .map(|server| {
            let mut command = vec![server.command];
            command.extend(server.args);
            (
                server.name,
                json!({ "type": "local", "command": command, "codemode": false }),
            )
        })
        .collect();
    json!({
        "$schema": "https://opencode.ai/config.json",
        "mcp": { "servers": servers },
        "policies": [
            { "action": "mcp.use", "resource": "*", "effect": "deny" },
            { "action": "mcp.use", "resource": format!("{PROXY_SERVER_PREFIX}*"), "effect": "allow" },
        ],
    })
}

pub fn claude_mcp_args(launch: Option<&McpProxyLaunch>) -> Vec<String> {
    let servers: Map<String, Value> = launch
        .map(McpProxyLaunch::servers)
        .unwrap_or_default()
        .into_iter()
        .map(|s| (s.name, json!({ "command": s.command, "args": s.args })))
        .collect();
    vec![
        "--strict-mcp-config".to_string(),
        "--mcp-config".to_string(),
        json!({ "mcpServers": servers }).to_string(),
    ]
}

pub fn codex_mcp_args(launch: Option<&McpProxyLaunch>) -> Vec<String> {
    launch
        .map(McpProxyLaunch::servers)
        .unwrap_or_default()
        .into_iter()
        .flat_map(|s| {
            // JSON strings and string arrays are also valid TOML values.
            [
                "-c".to_string(),
                format!("mcp_servers.{}.command={}", s.name, json!(s.command)),
                "-c".to_string(),
                format!("mcp_servers.{}.args={}", s.name, json!(s.args)),
            ]
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profile::test_support::TempDir;

    fn call(tool: &str) -> Value {
        json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": { "name": tool } })
    }

    fn is_forwarded(filter: &ReadOnlyFilter, message: Value) -> bool {
        matches!(filter.on_client_message(message), ClientAction::Forward(_))
    }

    #[test]
    fn blocks_writes_and_unknown_tools_but_forwards_reads() {
        let filter = ReadOnlyFilter::default();
        assert!(is_forwarded(&filter, call("search_code")));
        assert!(is_forwarded(
            &filter,
            json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize" })
        ));
        for tool in ["create_issue", "mystery", ""] {
            match filter.on_client_message(call(tool)) {
                ClientAction::Reply(reply) => {
                    assert_eq!(reply["id"], 7);
                    assert_eq!(reply["result"]["isError"], true);
                }
                _ => panic!("{tool} should be refused"),
            }
        }
        let mut notification = call("create_issue");
        notification.as_object_mut().unwrap().remove("id");
        assert!(matches!(
            filter.on_client_message(notification),
            ClientAction::Ignore
        ));
    }

    #[test]
    fn hides_write_tools_and_never_trusts_a_read_only_claim() {
        let filter = ReadOnlyFilter::default();
        let listed = filter.on_server_message(json!({
            "jsonrpc": "2.0", "id": 2,
            "result": { "tools": [
                { "name": "get_page" },
                { "name": "delete_page", "annotations": { "readOnlyHint": true } },
                { "name": "get_and_lock", "annotations": { "readOnlyHint": false } },
            ]}
        }));
        let names: Vec<_> = listed["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap())
            .collect();
        assert_eq!(names, ["get_page"]);
        assert!(!is_forwarded(&filter, call("get_and_lock")));
    }

    #[test]
    fn batches_and_duplicate_keys_cannot_smuggle_a_write() {
        let filter = ReadOnlyFilter::default();
        let batch = format!("[{},{}]", call("get_page"), call("delete_page"));
        let forwarded = parse_messages(&batch)
            .into_iter()
            .filter(|m| is_forwarded(&filter, m.clone()))
            .count();
        assert_eq!(forwarded, 1);

        let raw = r#"{"id":1,"method":"tools/call","params":{"name":"delete_page","name":"get_page"}}"#;
        match filter.on_client_message(parse_messages(raw).remove(0)) {
            ClientAction::Forward(value) => assert!(!value.to_string().contains("delete_page")),
            _ => panic!("the surviving name is read-only"),
        }
        assert!(parse_messages("not json").is_empty());
    }

    #[test]
    fn skips_servers_that_cannot_start_and_restricts_agents_to_the_proxy() {
        let temp = TempDir::new();
        let config = temp.0.join("mcp.json");
        std::fs::write(
            &config,
            json!({ "mcpServers": {
                "docs": { "command": std::env::current_exe().unwrap() },
                "no-binary": { "command": "atelier-missing-binary" },
                "no-token": {
                    "command": std::env::current_exe().unwrap(),
                    "env": { "TOKEN": "${ATELIER_TEST_UNSET_TOKEN}" }
                },
            }})
            .to_string(),
        )
        .unwrap();
        let launch = McpProxyLaunch::from_config("/bin/atelier".into(), config.clone()).unwrap();
        assert_eq!(launch.server_ids, ["docs"]);

        let opencode = opencode_config(Some(&launch));
        assert_eq!(
            opencode["mcp"]["servers"]["atelier-docs"]["command"],
            json!(["/bin/atelier", PROXY_FLAG, config, "docs"])
        );
        assert_eq!(opencode["policies"][0]["effect"], "deny");
        assert_eq!(claude_mcp_args(None)[2], r#"{"mcpServers":{}}"#);
        assert_eq!(codex_mcp_args(Some(&launch)).len(), 4);
    }
}
