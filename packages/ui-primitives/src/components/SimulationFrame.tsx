import React, { useLayoutEffect, useMemo, useRef } from "react";
import { InlineFormattedText } from "./InlineFormattedText";
import {
  enhanceSvgCodeChildren,
  fitOverflowingSvgTexts,
} from "../svgCodeEnhance";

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

  const stageRef = useRef<HTMLDivElement | null>(null);
  const enhancedChildren = useMemo(
    () => enhanceSvgCodeChildren(children),
    [children],
  );

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    fitOverflowingSvgTexts(el);

    let cancelled = false;
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (fonts?.ready) {
      void fonts.ready.then(() => {
        if (!cancelled && stageRef.current) {
          fitOverflowingSvgTexts(stageRef.current);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [enhancedChildren]);

  return (
    <figure
      className={`al-sim-frame${className ? ` ${className}` : ""}`}
      data-breakout={breakout ? "true" : "false"}
      aria-label={title}
    >
      <div className="al-sim-frame__chrome">
        <div className="al-sim-frame__heading">
          <h3 className="al-sim-frame__title">
            <InlineFormattedText text={title} />
          </h3>
          {subtitle ? (
            <p className="al-sim-frame__subtitle">
              <InlineFormattedText text={subtitle} />
            </p>
          ) : null}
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

      <div ref={stageRef} className="al-sim-frame__stage">
        {enhancedChildren}
      </div>

      {controls ? <div className="al-sim-frame__controls">{controls}</div> : null}

      {caption ? (
        <figcaption className="al-sim-frame__caption">
          <InlineFormattedText text={caption} />
        </figcaption>
      ) : null}
    </figure>
  );
}
