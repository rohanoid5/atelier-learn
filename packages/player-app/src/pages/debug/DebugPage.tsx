import { useState } from "react";
import {
  clearFlagOverrides,
  FLAG_KEYS,
  FLAGS,
  getFlagDetails,
  getReleaseChannel,
  setFlagOverride,
  useFlagState,
} from "../../flags";
import { resetOnboarding } from "../../onboarding/onboardingState";
import { getActiveProfile, isDesktopRuntime } from "../../platform";
import {
  reopenSandbox,
  restoreRealProfile,
  startFreshInstall,
} from "../../platform/devSandbox";

const SOURCE_LABELS = {
  override: "Overridden",
  labs: "Labs",
  default: "Default",
} as const;

export default function DebugPage({ navigate }: { navigate: (path: string) => void }) {
  const flagState = useFlagState();
  const desktop = isDesktopRuntime();
  const sandbox = getActiveProfile() === "sandbox";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="al-home" aria-labelledby="debug-title">
      <header className="al-intake__masthead">
        <span className="al-intake__kicker">Debug builds only</span>
        <h1 id="debug-title" className="al-intake__title">
          Debug
        </h1>
        <dl className="al-intake__summary">
          <div>
            <dt>Channel</dt>
            <dd>{getReleaseChannel()}</dd>
          </div>
          <div>
            <dt>Runtime</dt>
            <dd>{desktop ? "Desktop" : "Browser"}</dd>
          </div>
          <div>
            <dt>Data</dt>
            <dd data-testid="debug-profile">{sandbox ? "Sandbox" : "Your real data"}</dd>
          </div>
        </dl>
      </header>

      {error ? (
        <p className="al-intake-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="al-intake__section" aria-labelledby="debug-fresh">
        <h2 id="debug-fresh" className="al-intake__h2">
          Fresh install
        </h2>
        <p className="al-intake-hint">
          {desktop
            ? "Opens an empty copy of the app with its own courses, progress, MCP servers, and keys. Your real data is not moved or deleted. Tools you are signed in to on this computer still show up; use debug-provider-state to hide them."
            : "The empty copy needs the desktop app. In the browser you can only reset the setup guide."}
        </p>
        <div className="al-intake-actions">
          {desktop && sandbox ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant="primary"
              disabled={busy}
              onClick={() => void run(restoreRealProfile)}
            >
              Restore my data
            </button>
          ) : null}
          {desktop ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant={sandbox ? "secondary" : "primary"}
              disabled={busy}
              onClick={() => void run(startFreshInstall)}
            >
              {sandbox ? "Start over" : "Start fresh install"}
            </button>
          ) : null}
          {desktop && !sandbox ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant="secondary"
              disabled={busy}
              onClick={() => void run(reopenSandbox)}
            >
              Reopen last sandbox
            </button>
          ) : null}
          <button
            type="button"
            className="al-intake-btn"
            data-variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await resetOnboarding();
                navigate("/welcome");
              })
            }
          >
            Reset setup guide only
          </button>
        </div>
      </section>

      <section className="al-intake__section" aria-labelledby="debug-flags">
        <div className="al-mcp__head">
          <h2 id="debug-flags" className="al-intake__h2">
            Feature flags
          </h2>
          <button
            type="button"
            className="al-intake-btn"
            data-variant="ghost"
            disabled={busy || Object.keys(flagState.overrides).length === 0}
            onClick={() => void run(clearFlagOverrides)}
          >
            Reset all
          </button>
        </div>
        <ul className="al-flags">
          {FLAG_KEYS.map((key) => {
            const flag = FLAGS[key];
            const { value, source } = getFlagDetails(key);
            return (
              <li key={key} className="al-flags__item" data-testid={`flag-${key}`}>
                <div className="al-flags__text">
                  <span className="al-flags__key">
                    <code>{key}</code>
                    <span className="al-flags__source" data-source={source}>
                      {SOURCE_LABELS[source]}
                    </span>
                  </span>
                  <p>{flag.description}</p>
                  <span className="al-flags__meta">
                    dev {flag.defaults.dev} · beta {flag.defaults.beta} · stable{" "}
                    {flag.defaults.stable}
                    {flag.removeBy ? ` · remove by ${flag.removeBy}` : ""}
                  </span>
                </div>
                <div className="al-flags__control">
                  <select
                    className="al-intake-input"
                    aria-label={`${key} value`}
                    value={value}
                    disabled={busy}
                    onChange={(e) => {
                      const next = e.target.value;
                      void run(() => setFlagOverride(key, next));
                    }}
                  >
                    {flag.variants.map((variant) => (
                      <option key={variant} value={variant}>
                        {variant}
                      </option>
                    ))}
                  </select>
                  {source === "override" ? (
                    <button
                      type="button"
                      className="al-intake-btn"
                      data-variant="ghost"
                      disabled={busy}
                      aria-label={`Reset ${key}`}
                      onClick={() => void run(() => setFlagOverride(key, null))}
                    >
                      Reset
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
