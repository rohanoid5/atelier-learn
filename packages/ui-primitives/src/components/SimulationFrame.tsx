import React from "react";

export interface SimulationFrameProps {
  title: string;
  subtitle?: string;
  caption?: string;
  readout?: React.ReactNode;
  controls?: React.ReactNode;
  onReset?: () => void;
  onStep?: () => void;
  onStepBack?: () => void;
  stepIndex?: number;
  stepLabel?: string;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  /** Breaks out to --stage-measure (1080px) in Editorial Lab */
  breakout?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function SimulationFrame({
  title,
  subtitle,
  caption,
  readout,
  controls,
  onReset,
  onStep,
  onStepBack,
  stepIndex,
  stepLabel = "STEP",
  isPlaying,
  onTogglePlay,
  breakout = true,
  children,
  className,
}: SimulationFrameProps) {
  const hasTransport =
    onReset !== undefined ||
    onStep !== undefined ||
    onStepBack !== undefined ||
    onTogglePlay !== undefined ||
    stepIndex !== undefined ||
    readout !== undefined;

  return (
    <figure
      className={`al-sim-frame${className ? ` ${className}` : ""}`}
      data-breakout={breakout ? "true" : "false"}
      aria-label={title}
    >
      <div className="al-sim-frame__chrome">
        <div className="al-sim-frame__heading">
          <h3 className="al-sim-frame__title">{title}</h3>
          {subtitle ? <p className="al-sim-frame__subtitle">{subtitle}</p> : null}
        </div>

        {hasTransport ? (
          <div className="al-sim-frame__actions">
            {readout}
            {stepIndex !== undefined ? (
              <span className="al-sim-frame__step-badge" aria-live="polite">
                <span>{stepLabel}</span>
                <strong>{String(stepIndex).padStart(2, "0")}</strong>
              </span>
            ) : null}
            {onStepBack ? (
              <button
                type="button"
                className="al-sim-frame__btn"
                onClick={onStepBack}
                disabled={stepIndex !== undefined && stepIndex <= 0}
                aria-label="Step backward"
              >
                -1
              </button>
            ) : null}
            {onStep ? (
              <button
                type="button"
                className="al-sim-frame__btn"
                onClick={onStep}
                aria-label="Step forward"
              >
                Step +1
              </button>
            ) : null}
            {onTogglePlay ? (
              <button
                type="button"
                className="al-sim-frame__btn"
                data-active={isPlaying ? "true" : "false"}
                onClick={onTogglePlay}
                aria-pressed={Boolean(isPlaying)}
              >
                {isPlaying ? "Pause" : "Run"}
              </button>
            ) : null}
            {onReset ? (
              <button
                type="button"
                className="al-sim-frame__btn"
                onClick={onReset}
              >
                Reset
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="al-sim-frame__stage">{children}</div>

      {controls ? <div className="al-sim-frame__controls">{controls}</div> : null}

      {caption ? <figcaption className="al-sim-frame__caption">{caption}</figcaption> : null}
    </figure>
  );
}
