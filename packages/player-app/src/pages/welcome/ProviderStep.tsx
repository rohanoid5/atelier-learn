import { useCallback, useEffect, useState } from "react";
import {
  completeOnboardingStep,
  updateOnboarding,
  useOnboarding,
} from "../../onboarding/onboardingState";
import {
  CLI_AGENT_META,
  getAiProviderAdapter,
  type AuthMode,
  type CliAgentMode,
  type ProviderStatusResponse,
} from "../../platform";
import { AiProviderForm } from "../settings/AiProviderDrawer";

const CLI_MODES: readonly CliAgentMode[] = ["claude", "opencode", "codex"];

interface DetectedTool {
  mode: Exclude<AuthMode, "byok">;
  label: string;
  ready: boolean;
  detail: string;
}

export function detectTools(status: ProviderStatusResponse): DetectedTool[] {
  const tools: DetectedTool[] = [];
  if (status.copilot.cliFound || status.copilot.authenticated) {
    tools.push({
      mode: "github-copilot",
      label: "GitHub Copilot",
      ready: status.copilot.authenticated,
      detail: status.copilot.authenticated
        ? status.copilot.login
          ? `Signed in as @${status.copilot.login}`
          : "Signed in"
        : "Installed, not signed in",
    });
  }
  for (const mode of CLI_MODES) {
    const cli = status[mode];
    if (!cli?.cliFound) continue;
    tools.push({
      mode,
      label: CLI_AGENT_META[mode].label,
      ready: cli.authenticated,
      detail: cli.authenticated ? "Installed, sign-in found" : "Installed, not signed in",
    });
  }
  return tools.sort((a, b) => Number(b.ready) - Number(a.ready));
}

/** Keeps the saved model when it still applies; otherwise picks one the tool offers. */
async function pickModel(
  mode: DetectedTool["mode"],
  status: ProviderStatusResponse,
): Promise<string> {
  const saved = status.settings.authMode === mode ? status.settings.model : "";
  if (mode !== "github-copilot") return saved || CLI_AGENT_META[mode].defaultModel;
  const models = await getAiProviderAdapter()
    .listModels({ authMode: mode, byokProvider: status.settings.byokProvider })
    .catch(() => []);
  return models.some((m) => m.id === saved) ? saved : (models[0]?.id ?? saved);
}

export function ProviderStep({ onContinue }: { onContinue: () => void }) {
  const { verifiedProvider } = useOnboarding();
  const [status, setStatus] = useState<ProviderStatusResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      setStatus(await getAiProviderAdapter().getStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const testSaved = useCallback(async () => {
    setBusy("Testing the connection…");
    setError(null);
    try {
      const result = await getAiProviderAdapter().testConnection();
      updateOnboarding({ verifiedProvider: result.providerLabel });
      completeOnboardingStep("provider");
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }, []);

  const connect = async (tool: DetectedTool) => {
    if (!status) return;
    setBusy(`Connecting ${tool.label}…`);
    setError(null);
    try {
      const next = await getAiProviderAdapter().saveConfig({
        authMode: tool.mode,
        byokProvider: status.settings.byokProvider,
        model: await pickModel(tool.mode, status),
      });
      setStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
      return;
    }
    await testSaved();
  };

  const signIn = async () => {
    setBusy("Opening GitHub sign-in…");
    setError(null);
    try {
      const result = await getAiProviderAdapter().triggerCopilotOAuth();
      if (result.authenticated) await refresh();
      else setError(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const tools = status && !status.desktopOnly ? detectTools(status) : [];

  return (
    <>
      <p>
        You can use a coding tool you already have, or paste an API key. Sample
        courses work without one.
      </p>

      {verifiedProvider ? (
        <p className="al-welcome__ok" role="status">
          Connected: {verifiedProvider}
        </p>
      ) : null}

      {!status && !error ? (
        <p className="al-intake-hint">Looking for tools on this computer…</p>
      ) : null}
      {status?.desktopOnly ? (
        <p className="al-intake-hint">
          Providers can only be set up in the desktop app.
        </p>
      ) : null}
      {status && !status.desktopOnly && tools.length === 0 ? (
        <p className="al-intake-hint">
          No supported tools found on this computer. An API key is the quickest way
          to start.
        </p>
      ) : null}

      {tools.length > 0 ? (
        <ul className="al-welcome__list" aria-label="Tools found on this computer">
          {tools.map((tool, index) => (
            <li key={tool.mode}>
              <div>
                <strong>{tool.label}</strong>
                <span>{tool.detail}</span>
              </div>
              {tool.mode === "github-copilot" && !tool.ready ? (
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="secondary"
                  disabled={busy !== null}
                  onClick={() => void signIn()}
                >
                  Sign in
                </button>
              ) : (
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant={index === 0 && !verifiedProvider ? "primary" : "secondary"}
                  disabled={busy !== null}
                  onClick={() => void connect(tool)}
                >
                  Connect
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {busy ? (
        <p className="al-intake-hint" role="status">
          {busy}
        </p>
      ) : null}
      {error ? (
        <p className="al-intake-error" role="alert">
          {error}
        </p>
      ) : null}

      {showForm ? (
        <AiProviderForm onStatusChange={setStatus} onSaved={() => void testSaved()} />
      ) : null}

      <div className="al-intake-actions">
        {verifiedProvider ? (
          <button
            type="button"
            className="al-intake-btn"
            data-variant="primary"
            onClick={onContinue}
          >
            Continue
          </button>
        ) : null}
        {status && !status.desktopOnly ? (
          <>
            <button
              type="button"
              className="al-intake-btn"
              data-variant={tools.length === 0 && !showForm ? "primary" : "ghost"}
              aria-expanded={showForm}
              onClick={() => setShowForm((prev) => !prev)}
            >
              {showForm ? "Hide options" : "Use an API key or change the model"}
            </button>
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              disabled={busy !== null}
              onClick={() => void refresh()}
            >
              Check again
            </button>
          </>
        ) : null}
      </div>
    </>
  );
}
