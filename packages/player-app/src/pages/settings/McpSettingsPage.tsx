import React, { useCallback, useEffect, useState } from "react";
import {
  CLI_AGENT_META,
  formatActiveProviderLabel,
  getAiProviderAdapter,
  getAppTarget,
  getCompilerAdapter,
  getMcpConfigAdapter,
  getStorageAdapter,
  isDesktopRuntime,
  type CliAgentMode,
  type McpProbeResult,
  type McpServerSummary,
  type ProviderStatusResponse,
} from "../../platform";
import { AiProviderDrawer } from "./AiProviderDrawer";

const CLI_INTEGRATIONS: readonly CliAgentMode[] = [
  "claude",
  "opencode",
  "codex",
];

function probeBadgeMeta(probe: McpProbeResult | undefined, server: McpServerSummary): {
  label: string;
  tone: "pass" | "pending" | "fail";
} {
  if (!probe) {
    if (server.missingEnvVars.length > 0) {
      return {
        label: `Missing ${server.missingEnvVars.join(", ")}`,
        tone: "pending",
      };
    }
    return { label: "Unchecked", tone: "pending" };
  }
  switch (probe.status) {
    case "ready":
      return { label: "Ready", tone: "pass" };
    case "auth-required":
      return { label: "Auth required", tone: "pending" };
    case "missing-env":
      return { label: "Missing token", tone: "pending" };
    case "missing-path":
      return { label: "Missing path", tone: "pending" };
    case "missing-binary":
      return { label: "CLI missing", tone: "fail" };
    case "unreachable":
      return { label: "Unreachable", tone: "fail" };
  }
}

export function McpSettingsPage({
  navigate: _navigate,
  initialOpenProviderDrawer = false,
}: {
  navigate: (path: string) => void;
  initialOpenProviderDrawer?: boolean;
}) {
  const storage = getStorageAdapter();
  const compiler = getCompilerAdapter();
  const desktop = isDesktopRuntime();
  const [drawerOpen, setDrawerOpen] = useState(initialOpenProviderDrawer);
  const [providerStatus, setProviderStatus] =
    useState<ProviderStatusResponse | null>(null);

  const [mcpServers, setMcpServers] = useState<McpServerSummary[]>([]);
  const [mcpLoading, setMcpLoading] = useState(true);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [probesById, setProbesById] = useState<Record<string, McpProbeResult>>({});
  const [probingIds, setProbingIds] = useState<Record<string, boolean>>({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [newId, setNewId] = useState("");
  const [newCommand, setNewCommand] = useState("npx");
  const [newArgs, setNewArgs] = useState("");
  const [newEnvKey, setNewEnvKey] = useState("");
  const [newEnvVal, setNewEnvVal] = useState("");
  const [savingServer, setSavingServer] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const refreshMcpServers = useCallback(async () => {
    setMcpLoading(true);
    setMcpError(null);
    try {
      const list = await getMcpConfigAdapter().listServers();
      setMcpServers(list);
    } catch (err) {
      setMcpServers([]);
      setMcpError(
        err instanceof Error ? err.message : "Failed to load .mcp.json servers.",
      );
    } finally {
      setMcpLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getAiProviderAdapter()
      .getStatus()
      .then((res) => {
        if (!cancelled) setProviderStatus(res);
      })
      .catch(() => undefined);
    void refreshMcpServers();
    return () => {
      cancelled = true;
    };
  }, [refreshMcpServers]);

  const handleProbeServer = async (id: string) => {
    setProbingIds((prev) => ({ ...prev, [id]: true }));
    setMcpError(null);
    try {
      const probe = await getMcpConfigAdapter().probeServer(id);
      setProbesById((prev) => ({ ...prev, [id]: probe }));
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbingIds((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleProbeAll = async () => {
    await Promise.all(mcpServers.map((s) => handleProbeServer(s.id)));
  };

  const handleAddServer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newId.trim() || !newCommand.trim()) return;
    setSavingServer(true);
    setMcpError(null);
    try {
      const args = newArgs
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const env: Record<string, string> = {};
      if (newEnvKey.trim() && newEnvVal.trim()) {
        env[newEnvKey.trim()] = newEnvVal.trim();
      }
      await getMcpConfigAdapter().saveServer({
        id: newId.trim(),
        command: newCommand.trim(),
        args,
        env,
      });
      setNewId("");
      setNewCommand("npx");
      setNewArgs("");
      setNewEnvKey("");
      setNewEnvVal("");
      setShowAddForm(false);
      await refreshMcpServers();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingServer(false);
    }
  };

  const handleRemoveServer = async (id: string) => {
    setConfirmRemoveId(null);
    setMcpError(null);
    try {
      await getMcpConfigAdapter().removeServer(id);
      setProbesById((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await refreshMcpServers();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : String(err));
    }
  };

  const activeProviderSummary = formatActiveProviderLabel(providerStatus);

  return (
    <main className="al-home" aria-labelledby="settings-title">
      <header className="al-intake__masthead">
        <span className="al-intake__kicker">Atelier Learn · Studio Settings</span>
        <h1 id="settings-title" className="al-intake__title">
          Settings
        </h1>
        <p className="al-intake__lede">
          Configure your AI compiler integration (GitHub Copilot, Claude Code,
          OpenCode, Codex, or BYOK), inspect runtime adapters, and manage
          strictly read-only MCP servers.
        </p>
      </header>

      <section className="al-intake__section" aria-label="AI Provider">
        <h2 className="al-intake__h2">
          <span className="al-intake__h2-idx">01</span> AI Provider &amp; Agent Integrations
        </h2>
        <dl className="al-intake__summary">
          <div>
            <dt>Active provider</dt>
            <dd data-testid="active-ai-provider">{activeProviderSummary}</dd>
          </div>
          <div>
            <dt>Credential vault</dt>
            <dd>
              OS Keychain (<code>com.atelier.learn</code>)
              {providerStatus?.hasStoredSecret ? " · Key stored" : ""}
            </dd>
          </div>
        </dl>
        <div
          className="al-settings-agents"
          aria-label="Local CLI agent availability"
        >
          <div className="al-settings-agent">
            <span className="al-settings-agent__name">GitHub Copilot</span>
            <span
              className="al-intake-badge"
              data-tone={
                providerStatus?.copilot.authenticated ? "pass" : "pending"
              }
            >
              {providerStatus?.desktopOnly
                ? "Desktop app only"
                : providerStatus?.copilot.authenticated
                  ? "Ready"
                  : providerStatus?.copilot.cliFound
                    ? "Sign-in needed"
                    : "Not installed"}
            </span>
          </div>
          {CLI_INTEGRATIONS.map((cliId) => {
            const meta = CLI_AGENT_META[cliId];
            const stat = providerStatus?.[cliId];
            return (
              <div key={cliId} className="al-settings-agent">
                <span className="al-settings-agent__name">{meta.label}</span>
                <span
                  className="al-intake-badge"
                  data-tone={stat?.cliFound ? "pass" : "pending"}
                >
                  {providerStatus?.desktopOnly
                    ? "Desktop app only"
                    : stat?.cliFound
                      ? "Installed"
                      : "Not installed"}
                </span>
              </div>
            );
          })}
        </div>
        {providerStatus?.desktopOnly ? (
          <p className="al-intake-hint">
            The browser cannot check or run these tools. Here, your own coding
            agent compiles courses. To compile inside the app, run{" "}
            <code>pnpm tauri:dev</code>.
          </p>
        ) : null}
        <div className="al-intake-actions">
          <button
            type="button"
            className="al-intake-btn"
            data-variant="secondary"
            onClick={() => setDrawerOpen(true)}
          >
            Configure AI Provider
          </button>
        </div>
      </section>

      <section className="al-intake__section" aria-label="Runtime diagnostics">
        <h2 className="al-intake__h2">
          <span className="al-intake__h2-idx">02</span> Active runtime adapters
        </h2>
        <dl className="al-intake__summary">
          <div>
            <dt>App target</dt>
            <dd>{getAppTarget()}</dd>
          </div>
          <div>
            <dt>Shell runtime</dt>
            <dd>{desktop ? "Tauri v2 Desktop" : "Browser Dev"}</dd>
          </div>
          <div>
            <dt>Storage backend</dt>
            <dd>{storage.backend === "sqlite" ? "SQLite (sqlite:atelier.db)" : "IndexedDB / localStorage"}</dd>
          </div>
          <div>
            <dt>Compiler bridge</dt>
            <dd>{compiler.mode}</dd>
          </div>
        </dl>
      </section>

      <section
        className="al-intake__section"
        aria-label="Read-only MCP sources"
        data-testid="mcp-servers-section"
      >
        <div className="al-mcp__head">
          <h2 className="al-intake__h2">
            <span className="al-intake__h2-idx">03</span> Connected MCP servers &amp; read-only guardrails
          </h2>
          <div className="al-intake-actions">
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              disabled={mcpLoading || mcpServers.length === 0}
              onClick={() => void handleProbeAll()}
            >
              Test all
            </button>
            <button
              type="button"
              className="al-intake-btn"
              data-variant="secondary"
              aria-expanded={showAddForm}
              onClick={() => setShowAddForm((prev) => !prev)}
            >
              {showAddForm ? "Cancel" : "+ Add MCP server"}
            </button>
          </div>
        </div>

        <p className="al-mcp__guardrail">
          <strong>Runtime Read-Only Enforcement:</strong> Mutating MCP tools (
          <code>create_*</code>, <code>update_*</code>, <code>delete_*</code>,{" "}
          <code>post_*</code>, <code>push_*</code>, <code>merge_*</code>) are
          blocked at the compiler permission layer. File writes are confined to
          the target course directory.
        </p>

        {mcpError ? (
          <p className="al-intake-error" role="alert">
            {mcpError}
          </p>
        ) : null}

        {showAddForm ? (
          <form className="al-mcp__form" onSubmit={(e) => void handleAddServer(e)}>
            <div className="al-mcp__form-grid">
              <label className="al-intake-field">
                <span className="al-intake-label">Server ID</span>
                <input
                  type="text"
                  className="al-intake-input al-intake-input--mono"
                  placeholder="e.g. slack-readonly"
                  value={newId}
                  onChange={(e) => setNewId(e.target.value)}
                  required
                />
              </label>
              <label className="al-intake-field">
                <span className="al-intake-label">Command</span>
                <input
                  type="text"
                  className="al-intake-input al-intake-input--mono"
                  placeholder="npx"
                  value={newCommand}
                  onChange={(e) => setNewCommand(e.target.value)}
                  required
                />
              </label>
            </div>
            <label className="al-intake-field">
              <span className="al-intake-label">Arguments (space-separated)</span>
              <input
                type="text"
                className="al-intake-input al-intake-input--mono"
                placeholder="-y @modelcontextprotocol/server-filesystem ./local-sources"
                value={newArgs}
                onChange={(e) => setNewArgs(e.target.value)}
              />
            </label>
            <div className="al-mcp__form-grid">
              <label className="al-intake-field">
                <span className="al-intake-label">Env var key (optional)</span>
                <input
                  type="text"
                  className="al-intake-input al-intake-input--mono"
                  placeholder="GITHUB_PERSONAL_ACCESS_TOKEN"
                  value={newEnvKey}
                  onChange={(e) => setNewEnvKey(e.target.value)}
                />
              </label>
              <label className="al-intake-field">
                <span className="al-intake-label">Env value / placeholder</span>
                <input
                  type="text"
                  className="al-intake-input al-intake-input--mono"
                  placeholder="${GITHUB_READONLY_TOKEN}"
                  value={newEnvVal}
                  onChange={(e) => setNewEnvVal(e.target.value)}
                />
              </label>
            </div>
            <div className="al-intake-actions">
              <button
                type="submit"
                className="al-intake-btn"
                data-variant="primary"
                disabled={savingServer}
              >
                {savingServer ? "Saving…" : "Save to .mcp.json"}
              </button>
            </div>
          </form>
        ) : null}

        {mcpLoading ? (
          <p className="al-intake-hint">Inspecting configured MCP servers…</p>
        ) : mcpServers.length === 0 ? (
          <p className="al-intake-hint">
            No MCP servers configured in <code>.mcp.json</code> yet. Add a
            read-only server above to ingest live docs, repos, or local files.
          </p>
        ) : (
          <ul className="al-mcp__list">
            {mcpServers.map((server) => {
              const probe = probesById[server.id];
              const badge = probeBadgeMeta(probe, server);
              const isProbing = Boolean(probingIds[server.id]);
              return (
                <li
                  key={server.id}
                  className="al-mcp__item"
                  data-testid={`mcp-server-${server.id}`}
                >
                  <div className="al-mcp__item-main">
                    <div className="al-mcp__item-top">
                      <span className="al-home__topic">{server.id}</span>
                      <span className="al-mcp__transport">
                        {server.transport === "remote-sse" ? "REMOTE SSE" : "STDIO"}
                      </span>
                      <span className="al-intake-badge" data-tone="pass">
                        Read-only
                      </span>
                      <span className="al-intake-badge" data-tone={badge.tone}>
                        {isProbing ? "Testing…" : badge.label}
                      </span>
                    </div>
                    <code className="al-mcp__cmd">
                      {server.command} {server.args.join(" ")}
                    </code>
                    {server.envKeys.length > 0 ? (
                      <span className="al-home__meta">
                        Env: {server.envKeys.join(", ")}
                      </span>
                    ) : null}
                    {probe ? (
                      <span className="al-mcp__detail" data-status={probe.status}>
                        {probe.detail}
                      </span>
                    ) : null}
                  </div>
                  <div className="al-mcp__item-actions">
                    <button
                      type="button"
                      className="al-intake-btn"
                      data-variant="ghost"
                      disabled={isProbing}
                      onClick={() => void handleProbeServer(server.id)}
                    >
                      {isProbing ? "Testing…" : "Test"}
                    </button>
                    {confirmRemoveId === server.id ? (
                      <>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="secondary"
                          onClick={() => void handleRemoveServer(server.id)}
                        >
                          Confirm remove
                        </button>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="ghost"
                          onClick={() => setConfirmRemoveId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="al-intake-btn"
                        data-variant="ghost"
                        onClick={() => setConfirmRemoveId(server.id)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <AiProviderDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onStatusChange={setProviderStatus}
      />
    </main>
  );
}
