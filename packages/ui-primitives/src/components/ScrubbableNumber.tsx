import React, { useCallback, useEffect, useRef, useState } from "react";

export interface ScrubbableNumberProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Horizontal drag pixels per single step (default: 6) */
  dragSensitivity?: number;
  unit?: string;
  prefix?: string;
  label?: string;
  format?: (value: number) => string;
  precision?: number;
  disabled?: boolean;
  className?: string;
  id?: string;
}

function decimalsForStep(step: number): number {
  const s = String(step);
  const dot = s.indexOf(".");
  return dot === -1 ? 0 : s.length - dot - 1;
}

function clampAndRound(
  raw: number,
  step: number,
  min?: number,
  max?: number,
  precision?: number,
): number {
  let clamped = raw;
  if (min !== undefined) clamped = Math.max(min, clamped);
  if (max !== undefined) clamped = Math.min(max, clamped);
  const decimals = precision ?? decimalsForStep(step);
  const factor = 10 ** decimals;
  return Math.round(clamped * factor) / factor;
}

export function ScrubbableNumber({
  value,
  onChange,
  min,
  max,
  step = 1,
  dragSensitivity = 6,
  unit,
  prefix,
  label,
  format,
  precision,
  disabled = false,
  className,
  id,
}: ScrubbableNumberProps) {
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startValue: number;
    moved: boolean;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const displayDecimals = precision ?? decimalsForStep(step);
  const formattedValue = format
    ? format(value)
    : displayDecimals > 0
      ? value.toFixed(displayDecimals)
      : String(value);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  useEffect(() => {
    if (!isScrubbing) return;
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = "ew-resize";
    return () => {
      document.body.style.cursor = prevCursor;
    };
  }, [isScrubbing]);

  const commitDelta = useCallback(
    (base: number, deltaSteps: number, effectiveStep: number) => {
      const next = clampAndRound(
        base + deltaSteps * effectiveStep,
        effectiveStep,
        min,
        max,
        precision ?? Math.max(decimalsForStep(step), decimalsForStep(effectiveStep)),
      );
      if (next !== value) {
        onChange(next);
      }
    },
    [max, min, onChange, precision, step, value],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus();
    if (typeof event.currentTarget.setPointerCapture === "function") {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointer events in JSDOM may not have an active pointer id
      }
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startValue: value,
      moved: false,
    };
    setIsScrubbing(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLSpanElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    if (Math.abs(dx) >= 2) {
      state.moved = true;
    }
    const multiplier = event.shiftKey ? 10 : event.altKey ? 0.1 : 1;
    const effectiveStep = step * multiplier;
    const steps = Math.trunc(dx / dragSensitivity);
    const next = clampAndRound(
      state.startValue + steps * effectiveStep,
      effectiveStep,
      min,
      max,
      precision ?? Math.max(decimalsForStep(step), decimalsForStep(effectiveStep)),
    );
    if (next !== value) {
      onChange(next);
    }
  };

  const finishDrag = (event: React.PointerEvent<HTMLSpanElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    if (typeof event.currentTarget.releasePointerCapture === "function") {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore when pointer capture was not active
      }
    }
    dragRef.current = null;
    setIsScrubbing(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>) => {
    if (disabled) return;
    const multiplier = event.shiftKey ? 10 : event.altKey ? 0.1 : 1;
    const effectiveStep = step * multiplier;

    switch (event.key) {
      case "ArrowUp":
      case "ArrowRight":
        event.preventDefault();
        commitDelta(value, 1, effectiveStep);
        break;
      case "ArrowDown":
      case "ArrowLeft":
        event.preventDefault();
        commitDelta(value, -1, effectiveStep);
        break;
      case "PageUp":
        event.preventDefault();
        commitDelta(value, 10, step);
        break;
      case "PageDown":
        event.preventDefault();
        commitDelta(value, -10, step);
        break;
      case "Home":
        if (min !== undefined) {
          event.preventDefault();
          onChange(clampAndRound(min, step, min, max, precision));
        }
        break;
      case "End":
        if (max !== undefined) {
          event.preventDefault();
          onChange(clampAndRound(max, step, min, max, precision));
        }
        break;
      case "Enter":
        event.preventDefault();
        setDraft(String(value));
        setIsEditing(true);
        break;
      default:
        break;
    }
  };

  const commitDraft = () => {
    const parsed = Number.parseFloat(draft);
    if (!Number.isNaN(parsed)) {
      onChange(clampAndRound(parsed, step, min, max, precision));
    }
    setIsEditing(false);
  };

  if (isEditing) {
    return (
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="decimal"
        className={`al-scrub__input${className ? ` ${className}` : ""}`}
        aria-label={label ?? "Numeric parameter"}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitDraft();
          } else if (e.key === "Escape") {
            e.preventDefault();
            setIsEditing(false);
          }
        }}
      />
    );
  }

  return (
    <span
      id={id}
      role="spinbutton"
      tabIndex={disabled ? -1 : 0}
      aria-label={label ?? "Scrubbable number"}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={`${prefix ?? ""}${formattedValue}${unit ? ` ${unit}` : ""}`}
      aria-disabled={disabled || undefined}
      data-scrubbing={isScrubbing ? "true" : "false"}
      data-disabled={disabled ? "true" : "false"}
      title="Drag horizontally or press Up/Down arrows (Shift for 10x, double-click to type)"
      className={`al-scrub${className ? ` ${className}` : ""}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onKeyDown={handleKeyDown}
      onDoubleClick={() => {
        if (disabled) return;
        setDraft(String(value));
        setIsEditing(true);
      }}
    >
      {prefix ? <span className="al-scrub__unit">{prefix}</span> : null}
      <span>{formattedValue}</span>
      {unit ? <span className="al-scrub__unit">{unit}</span> : null}
    </span>
  );
}
