import type {
  McpProbeResult,
  McpServerSummary,
} from "../server/courseBridge";
import { isDesktopRuntime } from "./runtime";

export type { McpProbeResult, McpServerSummary };

export interface McpServerInput {
  id: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface McpConfigAdapter {
  listServers: () => Promise<McpServerSummary[]>;
  saveServer: (input: McpServerInput) => Promise<McpServerSummary>;
  removeServer: (id: string) => Promise<boolean>;
  probeServer: (id: string) => Promise<McpProbeResult>;
}

const desktopMcpAdapter: McpConfigAdapter = {
  async listServers() {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<McpServerSummary[]>("list_mcp_servers");
  },
  async saveServer(input) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<McpServerSummary>("save_mcp_server", { server: input });
  },
  async removeServer(id) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<boolean>("remove_mcp_server", { id });
  },
  async probeServer(id) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<McpProbeResult>("probe_mcp_server", { id });
  },
};

const webMcpAdapter: McpConfigAdapter = {
  async listServers() {
    const res = await fetch("/api/mcp/servers");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { servers: McpServerSummary[] };
    return body.servers ?? [];
  },
  async saveServer(input) {
    const res = await fetch("/api/mcp/servers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const body = (await res.json().catch(() => ({}))) as {
      server?: McpServerSummary;
      error?: string;
    };
    if (!res.ok || !body.server) {
      throw new Error(body.error ?? `Failed to save MCP server (HTTP ${res.status})`);
    }
    return body.server;
  },
  async removeServer(id) {
    const res = await fetch(
      `/api/mcp/servers?id=${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { removed?: boolean };
    return Boolean(body.removed);
  },
  async probeServer(id) {
    const res = await fetch("/api/mcp/probe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      probe?: McpProbeResult;
      error?: string;
    };
    if (!res.ok || !body.probe) {
      throw new Error(body.error ?? `Probe failed (HTTP ${res.status})`);
    }
    return body.probe;
  },
};

let overrideAdapter: McpConfigAdapter | null = null;

export function setMcpConfigAdapterForTest(
  adapter: McpConfigAdapter | null,
): void {
  overrideAdapter = adapter;
}

export function getMcpConfigAdapter(): McpConfigAdapter {
  if (overrideAdapter) return overrideAdapter;
  return isDesktopRuntime() ? desktopMcpAdapter : webMcpAdapter;
}
