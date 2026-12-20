import React, { useEffect, useState } from "react";
import { clearDraft } from "../../intake/request";
import {
  BYOK_PROVIDER_DEFAULTS,
  formatRouteHref,
  getAiProviderAdapter,
  getAppTarget,
  getCompilerAdapter,
  getStorageAdapter,
  isDesktopRuntime,
  type ProviderStatusResponse,
} from "../../platform";
import { AiProviderDrawer } from "./AiProviderDrawer";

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

  const activeProviderSummary = providerStatus
    ? providerStatus.settings.authMode === "github-copilot"
      ? providerStatus.copilot.authenticated
        ? `GitHub Copilot${providerStatus.copilot.login ? ` (@${providerStatus.copilot.login})` : ""}`
        : "GitHub Copilot (sign-in required)"
      : `${BYOK_PROVIDER_DEFAULTS[providerStatus.settings.byokProvider].label} · ${providerStatus.settings.model}`
    : "Loading…";

  return (
    <main className="al-home" aria-labelledby="mcp-settings-title">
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
          ← Courses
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
          New course intake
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
        <span className="al-intake__kicker">Authoring Studio · Settings</span>
        <h1 id="mcp-settings-title" className="al-intake__title">
          Read-only MCP sources &amp; runtime adapters
        </h1>
        <p className="al-intake__lede">
          All MCP retrieval during curriculum compilation is strictly read-only.
          The compiler never posts messages, edits documents, or pushes commits.
        </p>
      </header>

      <section className="al-intake__section" aria-label="AI Provider">
        <h2 className="al-intake__h2">
          <span className="al-intake__h2-idx">01</span> AI Provider &amp; OS Keychain vault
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
              <span className="al-home__slug">{src.id}</span>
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
