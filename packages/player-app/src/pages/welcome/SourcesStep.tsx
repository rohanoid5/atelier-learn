import { useCallback, useEffect, useState } from "react";
import { useFlag } from "../../flags";
import { completeOnboardingStep } from "../../onboarding/onboardingState";
import {
  getAiProviderAdapter,
  getMcpConfigAdapter,
  isDesktopRuntime,
  type AuthMode,
  type McpProbeResult,
  type McpServerInput,
  type McpServerSummary,
} from "../../platform";
import { McpServerForm } from "../settings/McpServerForm";
import { mcpSupportNote } from "../settings/mcpSupport";

interface SourcePreset {
  id: string;
  label: string;
  detail: string;
  action: string;
  /** `null` when the user cancels. */
  build: () => Promise<McpServerInput | null>;
}

async function pickFolder(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    title: "Choose a folder to learn from",
    directory: true,
    multiple: false,
  });
  return typeof picked === "string" ? picked : null;
}

const PRESETS: readonly SourcePreset[] = [
  {
    id: "local-folder",
    label: "A folder on this computer",
    detail: "Notes, docs, or a code repository",
    action: "Choose folder…",
    build: async () => {
      const folder = await pickFolder();
      if (!folder) return null;
      return {
        id: "local-folder",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", folder],
      };
    },
  },
  {
    id: "context7",
    label: "Context7",
    detail: "Current docs for popular libraries",
    action: "Add",
    build: async () => ({
      id: "context7",
      command: "npx",
      args: ["-y", "@upstash/context7-mcp@latest"],
    }),
  },
  {
    id: "atlassian",
    label: "Jira and Confluence",
    detail: "Asks you to sign in through your browser on first use",
    action: "Add",
    build: async () => ({
      id: "atlassian",
      command: "npx",
      args: ["-y", "mcp-remote", "https://mcp.atlassian.com/v1/sse"],
    }),
  },
];

const PROBE_LABELS: Record<McpProbeResult["status"], string> = {
  ready: "Ready",
  "auth-required": "Added, sign-in needed on first use",
  "missing-env": "Added, but a token is missing",
  "missing-path": "Added, but the folder was not found",
  "missing-binary": "Needs Node.js. Install it from nodejs.org, then check again.",
  unreachable: "Added, but not reachable right now",
};

export function SourcesStep({ onContinue }: { onContinue: () => void }) {
  const flagValue = useFlag("mcp-sources");
  const [servers, setServers] = useState<McpServerSummary[]>([]);
  const [probes, setProbes] = useState<Record<string, McpProbeResult>>({});
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const probe = useCallback(async (id: string) => {
    const result = await getMcpConfigAdapter().probeServer(id);
    setProbes((prev) => ({ ...prev, [id]: result }));
    if (result.status === "ready" || result.status === "auth-required") {
      completeOnboardingStep("sources");
    }
  }, []);

  useEffect(() => {
    getMcpConfigAdapter()
      .listServers()
      .then(setServers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    getAiProviderAdapter()
      .getStatus()
      .then((s) => setAuthMode(s.desktopOnly ? null : s.settings.authMode))
      .catch(() => undefined);
  }, []);

  const track = async (id: string, action: () => Promise<void>) => {
    setBusyId(id);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleSaved = async (server: McpServerSummary) => {
    setServers((prev) => [...prev.filter((s) => s.id !== server.id), server]);
    await probe(server.id);
  };

  const presets = PRESETS.filter((p) => p.id !== "local-folder" || isDesktopRuntime());
  const others = servers.filter((s) => !PRESETS.some((p) => p.id === s.id));
  const note = mcpSupportNote(authMode, flagValue);
  const added = servers.length > 0;

  const statusFor = (id: string, fallback: string) => {
    const result = probes[id];
    if (result) return PROBE_LABELS[result.status];
    return servers.some((s) => s.id === id) ? "Added" : fallback;
  };

  return (
    <>
      <p>
        Courses are more useful when they draw on your own material. Atelier only
        reads from these. It blocks tools that post, edit, or delete.
      </p>
      {note ? <p className="al-welcome__note">{note}</p> : null}

      <ul className="al-welcome__list" aria-label="Sources">
        {presets.map((preset) => {
          const exists = servers.some((s) => s.id === preset.id);
          return (
            <li key={preset.id}>
              <div>
                <strong>{preset.label}</strong>
                <span>{statusFor(preset.id, preset.detail)}</span>
              </div>
              <button
                type="button"
                className="al-intake-btn"
                data-variant="secondary"
                aria-label={`${exists ? "Check" : preset.action} ${preset.label}`}
                disabled={busyId !== null}
                onClick={() =>
                  void track(preset.id, async () => {
                    if (exists) {
                      await probe(preset.id);
                      return;
                    }
                    const input = await preset.build();
                    if (input) await handleSaved(await getMcpConfigAdapter().saveServer(input));
                  })
                }
              >
                {busyId === preset.id ? "Checking…" : exists ? "Check" : preset.action}
              </button>
            </li>
          );
        })}
        {others.map((server) => (
          <li key={server.id}>
            <div>
              <strong>{server.id}</strong>
              <span>{statusFor(server.id, "Added")}</span>
            </div>
            <button
              type="button"
              className="al-intake-btn"
              data-variant="secondary"
              aria-label={`Check ${server.id}`}
              disabled={busyId !== null}
              onClick={() => void track(server.id, () => probe(server.id))}
            >
              {busyId === server.id ? "Checking…" : "Check"}
            </button>
          </li>
        ))}
      </ul>

      {error ? (
        <p className="al-intake-error" role="alert">
          {error}
        </p>
      ) : null}
      {showForm ? (
        <McpServerForm
          onSaved={(server) => {
            setShowForm(false);
            void track(server.id, () => handleSaved(server));
          }}
        />
      ) : null}

      <div className="al-intake-actions">
        <button
          type="button"
          className="al-intake-btn"
          data-variant={added ? "primary" : "secondary"}
          onClick={onContinue}
        >
          {added ? "Continue" : "Skip this step"}
        </button>
        <button
          type="button"
          className="al-intake-btn"
          data-variant="ghost"
          aria-expanded={showForm}
          onClick={() => setShowForm((prev) => !prev)}
        >
          {showForm ? "Hide form" : "Add another MCP server"}
        </button>
      </div>
    </>
  );
}
