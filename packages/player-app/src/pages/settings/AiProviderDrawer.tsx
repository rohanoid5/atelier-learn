import React, { useCallback, useEffect, useState } from "react";
import {
  BYOK_PROVIDER_DEFAULTS,
  CLI_AGENT_META,
  getAiProviderAdapter,
  isCliAgentMode,
  type AuthMode,
  type ByokProviderKind,
  type CliAgentMode,
  type CopilotOAuthResult,
  type ProviderModelOption,
  type ProviderStatusResponse,
} from "../../platform";

const BYOK_PROVIDERS: readonly ByokProviderKind[] = [
  "anthropic",
  "openai",
  "gemini",
  "ollama",
];

const CLI_AGENT_MODES: readonly CliAgentMode[] = [
  "claude",
  "opencode",
  "codex",
];

const CUSTOM_MODEL_SENTINEL = "__atelier_custom_model__";

function ModelPickerField({
  id,
  label,
  model,
  placeholder,
  emptyLabel,
  allowEmptyDefault = false,
  models,
  fetching,
  fetchError,
  onSelectModel,
  onFetchModels,
}: {
  id: string;
  label: string;
  model: string;
  placeholder: string;
  emptyLabel?: string;
  allowEmptyDefault?: boolean;
  models: ProviderModelOption[];
  fetching: boolean;
  fetchError: string | null;
  onSelectModel: (next: string) => void;
  onFetchModels: () => void;
}) {
  const [customMode, setCustomMode] = useState(false);

  const hasCurrentInList = models.some((m) => m.id === model);
  const selectValue = customMode
    ? CUSTOM_MODEL_SENTINEL
    : allowEmptyDefault && !model.trim()
      ? ""
      : model || (models[0]?.id ?? "");

  return (
    <div className="al-intake-field">
      <div className="al-drawer__status-row">
        <label htmlFor={id} className="al-intake-label">
          {label}
        </label>
        <div className="al-drawer__model-actions">
          {models.length > 0 ? (
            <span className="al-drawer__model-count">
              {String(models.length).padStart(2, "0")} available
            </span>
          ) : null}
          <button
            type="button"
            className="al-intake-btn"
            data-variant="ghost"
            disabled={fetching}
            onClick={onFetchModels}
          >
            {fetching ? "Fetching…" : "Fetch models"}
          </button>
        </div>
      </div>

      <select
        id={id}
        className="al-intake-input al-intake-input--mono"
        value={selectValue}
        disabled={fetching && models.length === 0}
        onChange={(e) => {
          const val = e.target.value;
          if (val === CUSTOM_MODEL_SENTINEL) {
            setCustomMode(true);
          } else {
            setCustomMode(false);
            onSelectModel(val);
          }
        }}
      >
        {allowEmptyDefault ? (
          <option value="">
            {emptyLabel ?? "Use CLI default model"}
          </option>
        ) : null}
        {!hasCurrentInList && model.trim().length > 0 ? (
          <option value={model}>{model} (current)</option>
        ) : null}
        {!allowEmptyDefault && models.length === 0 && !model.trim() ? (
          <option value="">
            {fetching
              ? "Loading available models…"
              : emptyLabel ?? "Click Fetch models to load catalog"}
          </option>
        ) : null}
        {models.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.name && opt.name !== opt.id
              ? `${opt.name} — ${opt.id}`
              : opt.id}
          </option>
        ))}
        <option value={CUSTOM_MODEL_SENTINEL}>Custom model ID…</option>
      </select>

      {customMode ? (
        <input
          aria-label="Custom model ID"
          type="text"
          className="al-intake-input al-intake-input--mono"
          value={model}
          placeholder={placeholder}
          onChange={(e) => onSelectModel(e.target.value)}
        />
      ) : null}

      {fetchError ? (
        <p className="al-intake-hint" role="alert">
          {fetchError}
        </p>
      ) : null}
    </div>
  );
}

export function AiProviderDrawer({
  open,
  onClose,
  onStatusChange,
}: {
  open: boolean;
  onClose: () => void;
  onStatusChange?: (status: ProviderStatusResponse) => void;
}) {
  const [status, setStatus] = useState<ProviderStatusResponse | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("github-copilot");
  const [byokProvider, setByokProvider] =
    useState<ByokProviderKind>("anthropic");
  const [model, setModel] = useState("claude-sonnet-4-5");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [models, setModels] = useState<ProviderModelOption[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [oauthResult, setOauthResult] = useState<CopilotOAuthResult | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    tone: "pass" | "fail";
    message: string;
  } | null>(null);

  const fetchModelsFor = useCallback(
    async (params: {
      authMode: AuthMode;
      byokProvider: ByokProviderKind;
      endpointUrl?: string;
      apiKey?: string;
    }) => {
      setFetchingModels(true);
      setModelsError(null);
      try {
        const list = await getAiProviderAdapter().listModels({
          authMode: params.authMode,
          byokProvider: params.byokProvider,
          endpointUrl: params.endpointUrl?.trim() || undefined,
          apiKey: params.apiKey?.trim() || undefined,
        });
        setModels(list);
        if (list.length > 0) {
          setModel((current) => {
            if (current && list.some((m) => m.id === current)) {
              return current;
            }
            return list[0]?.id ?? current;
          });
        }
      } catch (err) {
        setModels([]);
        setModelsError(err instanceof Error ? err.message : String(err));
      } finally {
        setFetchingModels(false);
      }
    },
    [],
  );

  const hydrateFromStatus = useCallback(
    (next: ProviderStatusResponse) => {
      setStatus(next);
      setAuthMode(next.settings.authMode);
      setByokProvider(next.settings.byokProvider);
      setModel(next.settings.model);
      setEndpointUrl(next.settings.endpointUrl ?? "");
      onStatusChange?.(next);
    },
    [onStatusChange],
  );

  const refreshStatus = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    setOauthResult(null);
    try {
      const next = await getAiProviderAdapter().getStatus();
      hydrateFromStatus(next);
      // Automatically populate the model dropdown when credentials are ready.
      const mode = next.settings.authMode;
      const shouldAutoFetch =
        (mode === "github-copilot" && next.copilot.authenticated) ||
        (mode === "opencode" && Boolean(next.opencode?.cliFound)) ||
        mode === "claude" ||
        mode === "codex" ||
        (mode === "byok" &&
          (next.hasStoredSecret || next.settings.byokProvider === "ollama"));

      if (shouldAutoFetch) {
        void fetchModelsFor({
          authMode: mode,
          byokProvider: next.settings.byokProvider,
          endpointUrl: next.settings.endpointUrl,
        });
      }
    } catch (err) {
      setFeedback({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [fetchModelsFor, hydrateFromStatus]);

  useEffect(() => {
    if (!open) return;
    void refreshStatus();
  }, [open, refreshStatus]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const providerMeta = BYOK_PROVIDER_DEFAULTS[byokProvider];

  const handleSwitchAuthMode = (nextMode: AuthMode) => {
    setAuthMode(nextMode);
    setApiKeyInput("");
    setModels([]);
    setModelsError(null);
    if (isCliAgentMode(nextMode)) {
      const cliMeta = CLI_AGENT_META[nextMode];
      const restoredModel =
        status?.settings.authMode === nextMode
          ? status.settings.model
          : cliMeta.defaultModel;
      setModel(restoredModel);
      if (nextMode !== "opencode" || status?.opencode?.cliFound) {
        void fetchModelsFor({
          authMode: nextMode,
          byokProvider,
        });
      }
      return;
    }
    if (nextMode === "github-copilot") {
      if (status?.settings.authMode === "github-copilot") {
        setModel(status.settings.model);
      }
      if (status?.copilot.authenticated) {
        void fetchModelsFor({
          authMode: "github-copilot",
          byokProvider,
        });
      }
    } else if (nextMode === "byok") {
      if (status?.settings.authMode !== "byok") {
        setModel(BYOK_PROVIDER_DEFAULTS[byokProvider].defaultModel);
      }
      if (
        byokProvider === "ollama" ||
        (status?.hasStoredSecret &&
          status.storedSecretAccount === `byok:${byokProvider}`)
      ) {
        void fetchModelsFor({
          authMode: "byok",
          byokProvider,
          endpointUrl,
        });
      }
    }
  };

  const handleSelectByokProvider = (nextProvider: ByokProviderKind) => {
    setByokProvider(nextProvider);
    const meta = BYOK_PROVIDER_DEFAULTS[nextProvider];
    const nextEndpoint = nextProvider === "ollama" ? meta.defaultEndpoint : "";
    setModel(meta.defaultModel);
    setEndpointUrl(nextEndpoint);
    setApiKeyInput("");
    setModels([]);
    setModelsError(null);
    if (nextProvider === "ollama") {
      void fetchModelsFor({
        authMode: "byok",
        byokProvider: nextProvider,
        endpointUrl: nextEndpoint,
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const resolvedModel =
        authMode === "opencode"
          ? model.trim()
          : isCliAgentMode(authMode)
            ? model.trim() || CLI_AGENT_META[authMode].defaultModel
            : authMode === "byok"
              ? model.trim() || providerMeta.defaultModel
              : model.trim() || "gpt-5";
      const next = await getAiProviderAdapter().saveConfig({
        authMode,
        byokProvider,
        model: resolvedModel,
        endpointUrl: endpointUrl.trim() || undefined,
        apiKey: apiKeyInput.trim() || undefined,
      });
      hydrateFromStatus(next);
      setApiKeyInput("");
      const savedMessage =
        authMode === "byok"
          ? "Saved provider configuration. Any API key was stored exclusively in the OS Keychain (com.atelier.learn)."
          : isCliAgentMode(authMode)
            ? `Saved ${CLI_AGENT_META[authMode].label} CLI as active AI provider.${apiKeyInput.trim() ? " Optional API key stored in OS Keychain." : ""}`
            : "Saved GitHub Copilot as active AI provider.";
      setFeedback({
        tone: "pass",
        message: savedMessage,
      });
    } catch (err) {
      setFeedback({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSecret = async () => {
    if (!status) return;
    setSaving(true);
    setFeedback(null);
    try {
      const next = await getAiProviderAdapter().deleteSecret(
        status.storedSecretAccount,
      );
      hydrateFromStatus(next);
      setFeedback({
        tone: "pass",
        message: `Removed stored credential (${status.storedSecretAccount}) from OS Keychain.`,
      });
    } catch (err) {
      setFeedback({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerOAuth = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await getAiProviderAdapter().triggerCopilotOAuth();
      setOauthResult(res);
      if (res.authenticated) {
        await refreshStatus();
      }
    } catch (err) {
      setFeedback({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="al-drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="al-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-provider-drawer-title"
        data-testid="ai-provider-drawer"
      >
        <header className="al-drawer__head">
          <div>
            <span className="al-intake__kicker">
              Settings · AI Provider Vault
            </span>
            <h2 id="ai-provider-drawer-title" className="al-drawer__title">
              AI Provider &amp; OS Keychain
            </h2>
          </div>
          <button
            type="button"
            className="al-intake-btn"
            data-variant="ghost"
            onClick={onClose}
            aria-label="Close AI Provider drawer"
          >
            Close
          </button>
        </header>

        <p className="al-intake-hint">
          Credentials are stored exclusively in your OS Keychain under service{" "}
          <code>com.atelier.learn</code> — never written to disk or SQLite.
        </p>

        <form className="al-drawer__form" onSubmit={(e) => void handleSave(e)}>
          <div className="al-intake-field">
            <span className="al-intake-label" id="ai-auth-mode-label">
              Authentication mode
            </span>
            <div
              className="al-intake-segmented al-drawer__mode-grid"
              role="radiogroup"
              aria-labelledby="ai-auth-mode-label"
            >
              <button
                type="button"
                role="radio"
                aria-checked={authMode === "github-copilot"}
                data-active={authMode === "github-copilot" ? "true" : "false"}
                className="al-intake-segmented__opt"
                onClick={() => handleSwitchAuthMode("github-copilot")}
              >
                <span>GitHub Copilot</span>
                <span className="al-intake-segmented__hint">
                  Crash-isolated stdio SDK
                </span>
              </button>
              {CLI_AGENT_MODES.map((cliId) => {
                const cliMeta = CLI_AGENT_META[cliId];
                const cliStat = status?.[cliId];
                return (
                  <button
                    key={cliId}
                    type="button"
                    role="radio"
                    aria-checked={authMode === cliId}
                    data-active={authMode === cliId ? "true" : "false"}
                    className="al-intake-segmented__opt"
                    onClick={() => handleSwitchAuthMode(cliId)}
                  >
                    <span>{cliMeta.label}</span>
                    <span className="al-intake-segmented__hint">
                      {cliStat?.cliFound ? "CLI installed" : cliMeta.shortHint}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={authMode === "byok"}
                data-active={authMode === "byok" ? "true" : "false"}
                className="al-intake-segmented__opt"
                onClick={() => handleSwitchAuthMode("byok")}
              >
                <span>Bring Your Own Key</span>
                <span className="al-intake-segmented__hint">
                  Anthropic, OpenAI, Gemini, Ollama
                </span>
              </button>
            </div>
          </div>

          {authMode === "github-copilot" ? (
            <section
              className="al-drawer__panel"
              aria-label="GitHub Copilot authentication"
            >
              <div className="al-drawer__status-row">
                <span className="al-intake-label">Copilot CLI / SDK status</span>
                <span
                  className="al-intake-badge"
                  data-tone={status?.copilot.authenticated ? "pass" : "warn"}
                >
                  {loading
                    ? "Checking…"
                    : status?.desktopOnly
                      ? "Desktop app only"
                      : status?.copilot.authenticated
                        ? status.copilot.login
                          ? `Signed in · @${status.copilot.login}`
                          : "Authenticated"
                        : "Not signed in"}
                </span>
              </div>

              <p className="al-intake-hint">
                {status?.copilot.statusMessage ??
                  "Checking local GitHub Copilot CLI and OAuth status…"}
              </p>

              <div className="al-intake-actions">
                {!status?.copilot.authenticated && !status?.desktopOnly ? (
                  <button
                    type="button"
                    className="al-intake-btn"
                    data-variant="secondary"
                    disabled={saving || loading}
                    onClick={() => void handleTriggerOAuth()}
                  >
                    Sign in with GitHub OAuth
                  </button>
                ) : null}
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="ghost"
                  disabled={saving || loading}
                  onClick={() => void refreshStatus()}
                >
                  Re-check status
                </button>
              </div>

              {oauthResult && !status?.copilot.authenticated ? (
                <div
                  className="al-intake-status"
                  data-tone={oauthResult.authenticated ? "pass" : "conflict"}
                  role="status"
                >
                  <p>{oauthResult.message}</p>
                  {oauthResult.commandHint ? (
                    <code>{oauthResult.commandHint}</code>
                  ) : null}
                </div>
              ) : null}

              <ModelPickerField
                id="copilot-model-select"
                label="Copilot model"
                model={model}
                placeholder="claude-sonnet-4.5"
                models={models}
                fetching={fetchingModels}
                fetchError={modelsError}
                onSelectModel={setModel}
                onFetchModels={() =>
                  void fetchModelsFor({
                    authMode: "github-copilot",
                    byokProvider,
                  })
                }
              />
            </section>
          ) : isCliAgentMode(authMode) ? (
            (() => {
              const cliMeta = CLI_AGENT_META[authMode];
              const cliStatus = status?.[authMode];
              const hasKeyForCli =
                Boolean(status?.hasStoredSecret) &&
                status?.storedSecretAccount === cliMeta.keychainAccount;

              return (
                <section
                  className="al-drawer__panel"
                  aria-label={`${cliMeta.label} CLI configuration`}
                >
                  <div className="al-drawer__status-row">
                    <span className="al-intake-label">
                      {cliMeta.label} CLI status
                    </span>
                    <span
                      className="al-intake-badge"
                      data-tone={
                        cliStatus?.cliFound
                          ? cliStatus.authenticated
                            ? "pass"
                            : "pending"
                          : "pending"
                      }
                    >
                      {loading
                        ? "Checking…"
                        : status?.desktopOnly
                          ? "Desktop app only"
                          : cliStatus?.cliFound
                            ? cliStatus.authenticated
                              ? cliStatus.version
                                ? `Ready · ${cliStatus.version}`
                                : "Ready"
                              : "Installed"
                            : "Not found on PATH"}
                    </span>
                  </div>

                  <p className="al-intake-hint">
                    {cliStatus?.statusMessage ??
                      `Checking local ${cliMeta.label} CLI (\`${cliMeta.binary}\`) installation…`}
                  </p>

                  {cliStatus?.cliPath ? (
                    <p className="al-intake-hint">
                      Binary: <code>{cliStatus.cliPath}</code>
                    </p>
                  ) : (
                    <p className="al-intake-hint">
                      Install: <code>{cliStatus?.installHint ?? cliMeta.installHint}</code>
                    </p>
                  )}

                  <div className="al-intake-actions">
                    <button
                      type="button"
                      className="al-intake-btn"
                      data-variant="ghost"
                      disabled={saving || loading}
                      onClick={() => void refreshStatus()}
                    >
                      Re-check status
                    </button>
                  </div>

                  {cliMeta.supportsOptionalApiKey ? (
                    <div className="al-intake-field">
                      <div className="al-drawer__status-row">
                        <label
                          htmlFor={`cli-apikey-${authMode}`}
                          className="al-intake-label"
                        >
                          {cliMeta.apiKeyLabel}
                        </label>
                        {hasKeyForCli ? (
                          <span className="al-intake-badge" data-tone="pass">
                            Stored in OS Keychain
                          </span>
                        ) : null}
                      </div>
                      <input
                        id={`cli-apikey-${authMode}`}
                        type="password"
                        autoComplete="off"
                        className="al-intake-input al-intake-input--mono"
                        value={apiKeyInput}
                        placeholder={
                          hasKeyForCli
                            ? "•••••••••••••••• (leave blank to keep stored key)"
                            : cliMeta.apiKeyPlaceholder
                        }
                        onChange={(e) => setApiKeyInput(e.target.value)}
                      />
                    </div>
                  ) : null}

                  <ModelPickerField
                    id={`cli-model-${authMode}`}
                    label={`${cliMeta.label} model`}
                    model={model}
                    placeholder={cliMeta.modelPlaceholder}
                    allowEmptyDefault={authMode === "opencode"}
                    emptyLabel={
                      authMode === "opencode"
                        ? "Use OpenCode default model"
                        : undefined
                    }
                    models={models}
                    fetching={fetchingModels}
                    fetchError={modelsError}
                    onSelectModel={setModel}
                    onFetchModels={() =>
                      void fetchModelsFor({
                        authMode,
                        byokProvider,
                        apiKey: apiKeyInput,
                      })
                    }
                  />

                  {hasKeyForCli ? (
                    <div className="al-intake-actions">
                      <button
                        type="button"
                        className="al-intake-btn"
                        data-variant="ghost"
                        disabled={saving}
                        onClick={() => void handleDeleteSecret()}
                      >
                        Remove stored key from Keychain
                      </button>
                    </div>
                  ) : null}
                </section>
              );
            })()
          ) : (
            <section
              className="al-drawer__panel"
              aria-label="BYOK provider configuration"
            >
              <div className="al-intake-field">
                <label htmlFor="byok-provider-select" className="al-intake-label">
                  Provider
                </label>
                <select
                  id="byok-provider-select"
                  className="al-intake-input"
                  value={byokProvider}
                  onChange={(e) =>
                    handleSelectByokProvider(
                      e.target.value as ByokProviderKind,
                    )
                  }
                >
                  {BYOK_PROVIDERS.map((id) => (
                    <option key={id} value={id}>
                      {BYOK_PROVIDER_DEFAULTS[id].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="al-intake-field">
                <label htmlFor="byok-endpoint-input" className="al-intake-label">
                  {byokProvider === "ollama"
                    ? "Local Ollama endpoint URL"
                    : "Custom endpoint URL (optional)"}
                </label>
                <input
                  id="byok-endpoint-input"
                  type="url"
                  className="al-intake-input al-intake-input--mono"
                  value={endpointUrl}
                  placeholder={providerMeta.defaultEndpoint}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                />
              </div>

              <div className="al-intake-field">
                <div className="al-drawer__status-row">
                  <label htmlFor="byok-apikey-input" className="al-intake-label">
                    {providerMeta.requiresApiKey
                      ? "API key (stored in OS Keychain)"
                      : "Optional auth token (stored in OS Keychain)"}
                  </label>
                  {status?.hasStoredSecret &&
                  status.storedSecretAccount === `byok:${byokProvider}` ? (
                    <span className="al-intake-badge" data-tone="pass">
                      Stored in OS Keychain
                    </span>
                  ) : null}
                </div>
                <input
                  id="byok-apikey-input"
                  type="password"
                  autoComplete="off"
                  className="al-intake-input al-intake-input--mono"
                  value={apiKeyInput}
                  placeholder={
                    status?.hasStoredSecret &&
                    status.storedSecretAccount === `byok:${byokProvider}`
                      ? "•••••••••••••••• (leave blank to keep stored key)"
                      : providerMeta.keyPlaceholder
                  }
                  onChange={(e) => setApiKeyInput(e.target.value)}
                />
              </div>

              <ModelPickerField
                id="byok-model-select"
                label="Model"
                model={model}
                placeholder={providerMeta.defaultModel}
                models={models}
                fetching={fetchingModels}
                fetchError={modelsError}
                onSelectModel={setModel}
                onFetchModels={() =>
                  void fetchModelsFor({
                    authMode: "byok",
                    byokProvider,
                    endpointUrl,
                    apiKey: apiKeyInput,
                  })
                }
              />

              {status?.hasStoredSecret &&
              status.storedSecretAccount === `byok:${byokProvider}` ? (
                <div className="al-intake-actions">
                  <button
                    type="button"
                    className="al-intake-btn"
                    data-variant="ghost"
                    disabled={saving}
                    onClick={() => void handleDeleteSecret()}
                  >
                    Remove stored key from Keychain
                  </button>
                </div>
              ) : null}
            </section>
          )}

          {feedback ? (
            <div
              className="al-intake-status"
              data-tone={feedback.tone}
              role="status"
            >
              <p>{feedback.message}</p>
            </div>
          ) : null}

          <div className="al-drawer__footer">
            <button
              type="submit"
              className="al-intake-btn"
              data-variant="primary"
              disabled={saving || Boolean(status?.desktopOnly)}
              title={
                status?.desktopOnly
                  ? "AI providers can only be set up in the desktop app"
                  : undefined
              }
            >
              {saving ? "Saving…" : "Save AI Provider"}
            </button>
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              onClick={onClose}
            >
              Done
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
