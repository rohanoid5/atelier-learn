import React, { useState } from "react";
import { getMcpConfigAdapter, type McpServerSummary } from "../../platform";

export function McpServerForm({
  onSaved,
}: {
  onSaved: (server: McpServerSummary) => void;
}) {
  const [id, setId] = useState("");
  const [command, setCommand] = useState("npx");
  const [args, setArgs] = useState("");
  const [envKey, setEnvKey] = useState("");
  const [envValue, setEnvValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!id.trim() || !command.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await getMcpConfigAdapter().saveServer({
        id: id.trim(),
        command: command.trim(),
        args: args.trim().split(/\s+/).filter(Boolean),
        env:
          envKey.trim() && envValue.trim()
            ? { [envKey.trim()]: envValue.trim() }
            : {},
      });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="al-mcp__form" onSubmit={(e) => void handleSubmit(e)}>
      <div className="al-mcp__form-grid">
        <label className="al-intake-field">
          <span className="al-intake-label">Server ID</span>
          <input
            type="text"
            className="al-intake-input al-intake-input--mono"
            placeholder="e.g. slack-readonly"
            value={id}
            onChange={(e) => setId(e.target.value)}
            required
          />
        </label>
        <label className="al-intake-field">
          <span className="al-intake-label">Command</span>
          <input
            type="text"
            className="al-intake-input al-intake-input--mono"
            placeholder="npx"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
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
          value={args}
          onChange={(e) => setArgs(e.target.value)}
        />
      </label>
      <div className="al-mcp__form-grid">
        <label className="al-intake-field">
          <span className="al-intake-label">Env var key (optional)</span>
          <input
            type="text"
            className="al-intake-input al-intake-input--mono"
            placeholder="GITHUB_PERSONAL_ACCESS_TOKEN"
            value={envKey}
            onChange={(e) => setEnvKey(e.target.value)}
          />
        </label>
        <label className="al-intake-field">
          <span className="al-intake-label">Env value / placeholder</span>
          <input
            type="text"
            className="al-intake-input al-intake-input--mono"
            placeholder="${GITHUB_READONLY_TOKEN}"
            value={envValue}
            onChange={(e) => setEnvValue(e.target.value)}
          />
        </label>
      </div>
      <p className="al-intake-hint">
        Values are saved as plain text. Write <code>{"${NAME}"}</code> to read an
        environment variable instead of saving a token.
      </p>
      {error ? (
        <p className="al-intake-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="al-intake-actions">
        <button
          type="submit"
          className="al-intake-btn"
          data-variant="primary"
          disabled={saving}
        >
          {saving ? "Saving…" : "Save to .mcp.json"}
        </button>
      </div>
    </form>
  );
}
