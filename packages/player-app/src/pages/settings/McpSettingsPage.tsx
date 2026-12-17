import React from "react";
import {
  formatRouteHref,
  getAppTarget,
  getCompilerAdapter,
  getStorageAdapter,
  isDesktopRuntime,
} from "../../platform";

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
}: {
  navigate: (path: string) => void;
}) {
  const storage = getStorageAdapter();
  const compiler = getCompilerAdapter();
  const desktop = isDesktopRuntime();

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
            navigate("/new");
          }}
        >
          New course intake
        </a>
      </div>

      <header className="al-intake__masthead">
        <span className="al-intake__kicker">Authoring Studio · MCP Settings</span>
        <h1 id="mcp-settings-title" className="al-intake__title">
          Read-only MCP sources &amp; runtime adapters
        </h1>
        <p className="al-intake__lede">
          All MCP retrieval during curriculum compilation is strictly read-only.
          The compiler never posts messages, edits documents, or pushes commits.
        </p>
      </header>

      <section className="al-intake__section" aria-label="Runtime diagnostics">
        <h2 className="al-intake__h2">
          <span className="al-intake__h2-idx">01</span> Active runtime adapters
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
          <span className="al-intake__h2-idx">02</span> Connected MCP source policies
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
    </main>
  );
}
