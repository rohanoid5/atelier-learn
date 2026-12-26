import { useState } from "react";
import { availableLabs, FLAGS, setLabsOptIn, useFlagState } from "../../flags";

export function LabsSection() {
  const { labs } = useFlagState();
  const [error, setError] = useState<string | null>(null);
  const available = availableLabs();
  if (available.length === 0) return null;

  return (
    <section className="al-intake__section" aria-label="Labs">
      <h2 className="al-intake__h2">
        <span className="al-intake__h2-idx">04</span> Labs
      </h2>
      <p className="al-intake-hint">
        Unfinished features you can try early. They may change or disappear.
      </p>
      {available.map((key) => (
        <label key={key} className="al-flag-toggle">
          <input
            type="checkbox"
            checked={labs.includes(key)}
            onChange={(e) => {
              setError(null);
              setLabsOptIn(key, e.target.checked).catch((err: unknown) =>
                setError(err instanceof Error ? err.message : String(err)),
              );
            }}
          />
          <span>{FLAGS[key].description}</span>
        </label>
      ))}
      {error ? (
        <p className="al-intake-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
