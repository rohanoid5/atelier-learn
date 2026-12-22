import React, { useId, useState } from "react";

export interface TokenListInputProps {
  label: string;
  hint?: string;
  placeholder: string;
  values: string[];
  onChange: (values: string[]) => void;
  /** Optional normalizer applied before dedupe and validation (e.g. GitHub URL -> owner/repo). */
  normalize?: (raw: string) => string;
  /** Return an error message to reject a token. */
  validate?: (token: string) => string | null;
  suggestions?: string[];
}

export function TokenListInput({
  label,
  hint,
  placeholder,
  values,
  onChange,
  normalize,
  validate,
  suggestions = [],
}: TokenListInputProps) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const hintId = useId();

  const add = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const token = normalize ? normalize(trimmed) : trimmed;
    if (!token) return;
    if (values.includes(token)) {
      setText("");
      return;
    }
    const problem = validate?.(token) ?? null;
    if (problem) {
      setError(problem);
      return;
    }
    onChange([...values, token]);
    setText("");
    setError(null);
  };

  const pending = suggestions.filter((s) => !values.includes(s));

  return (
    <div className="al-intake-tokens">
      <label className="al-intake-label" htmlFor={inputId}>
        {label}
      </label>
      {values.length > 0 ? (
        <ul className="al-intake-tokens__list" aria-label={`${label} selected`}>
          {values.map((v) => (
            <li key={v} className="al-intake-chip">
              <span>{v}</span>
              <button
                type="button"
                className="al-intake-chip__remove"
                aria-label={`Remove ${v}`}
                onClick={() => onChange(values.filter((x) => x !== v))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="al-intake-tokens__row">
        <input
          id={inputId}
          className="al-intake-input"
          value={text}
          placeholder={placeholder}
          aria-describedby={hint || error ? hintId : undefined}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && text === "" && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          onBlur={() => add(text)}
        />
        {pending.map((s) => (
          <button key={s} type="button" className="al-intake-btn" data-variant="ghost" onClick={() => add(s)}>
            + {s}
          </button>
        ))}
      </div>
      {error || hint ? (
        <p id={hintId} className="al-intake-hint" data-tone={error ? "fail" : undefined}>
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}
