import React, { useEffect, useState } from "react";
import { clearDraft } from "../../intake/request";
import {
  CLI_AGENT_META,
  formatActiveProviderLabel,
  formatRouteHref,
  getAiProviderAdapter,
  getAppTarget,
  getCompilerAdapter,
  getStorageAdapter,
  isDesktopRuntime,
  type CliAgentMode,
  type ProviderStatusResponse,
} from "../../platform";
import { AiProviderDrawer } from "./AiProviderDrawer";

const CLI_INTEGRATIONS: readonly CliAgentMode[] = [
  "claude",
  "opencode",
  "codex",
];

const MCP_SOURCES = [
  {
    id: "context7",
    label: "Context7 Library Docs",
    policy: "Read-only versioned API & specification retrieval",
  },
  {
    id: "github",
    label: "GitHub Repositories",
    policy: "Read-only code, commit, and PR inspection",
  },
  {
    id: "confluence",
    label: "Confluence Spaces",
    policy: "Read-only runbook and architecture page ingestion",
  },
  {
    id: "jira",
    label: "Jira Projects",
    policy: "Read-only incident and ticket timeline analysis",
  },
  {
    id: "slack",
    label: "Slack Channels",
    policy: "Read-only tribal-override & postmortem resolution",
  },
] as const;

export function McpSettingsPage({
  navigate,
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

  useEffect(() => {
    let cancelled = false;
    void getAiProviderAdapter()
      .getStatus()
      .then((res) => {
        if (!cancelled) setProviderStatus(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const activeProviderSummary = formatActiveProviderLabel(providerStatus);

  return (
    <main className="al-home" aria-labelledby="settings-title">
      <div className="al-intake-actions">
        <a
          href={formatRouteHref("/")}
          className="al-intake-btn"
          data-variant="ghost"
          onClick={(e) => {
            e.preventDefault();
            navigate("/");
          }}
        >
          ← Studio
        </a>
        <a
          href={formatRouteHref("/new")}
          className="al-intake-btn"
          data-variant="ghost"
          onClick={(e) => {
            e.preventDefault();
            clearDraft();
            navigate("/new");
          }}
        >
          Create new course
        </a>
        <button
          type="button"
          className="al-intake-btn"
          data-variant="primary"
          onClick={() => setDrawerOpen(true)}
        >
          AI Provider
        </button>
      </div>

      <header className="al-intake__masthead">
        <span className="al-intake__kicker">Atelier Learn · Studio Settings</span>
        <h1 id="settings-title" className="al-intake__title">
          Settings
        </h1>
        <p className="al-intake__lede">
          Configure your AI compiler integration (GitHub Copilot, Claude Code,
          OpenCode, Codex, or BYOK), inspect runtime adapters, and review
          strictly read-only MCP source policies.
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
              {providerStatus?.copilot.authenticated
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
                  {stat?.cliFound ? "Installed" : "Not installed"}
                </span>
              </div>
            );
          })}
        </div>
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

      <section className="al-intake__section" aria-label="Read-only MCP sources">
        <h2 className="al-intake__h2">
          <span className="al-intake__h2-idx">03</span> Connected MCP source policies
        </h2>
        <ul className="al-home__list">
          {MCP_SOURCES.map((src) => (
            <li key={src.id} className="al-home__item">
              <span className="al-home__topic">{src.label}</span>
              <span className="al-home__meta">{src.policy}</span>
              <span className="al-intake-badge" data-tone="pass">
                Read-only
              </span>
            </li>
          ))}
        </ul>
      </section>

      <AiProviderDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onStatusChange={setProviderStatus}
      />
    </main>
  );
}
