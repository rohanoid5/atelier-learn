import React from "react";
import { ScrubbableNumber } from "./ScrubbableNumber";

export interface ParameterItem {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  prefix?: string;
  format?: (value: number) => string;
  precision?: number;
  showSlider?: boolean;
}

export interface ParameterReadout {
  label: string;
  value: string | number;
  tone?: "default" | "accent" | "pass" | "fail" | "conflict";
}

export interface ParameterBarProps {
  parameters?: ParameterItem[];
  readouts?: ParameterReadout[];
  experiment?: { goal: string; reached: boolean; explanation: string };
  children?: React.ReactNode;
  className?: string;
  ariaLabel?: string;
}

/** The player can offer experiments without coupling authored widgets to course storage. */
export const ParameterBarExtension = React.createContext<
  ((props: Pick<ParameterBarProps, "parameters" | "readouts" | "experiment">) => React.ReactNode) | null
>(null);

export function ParameterBar({
  parameters,
  readouts,
  experiment,
  children,
  className,
  ariaLabel = "Simulation parameters",
}: ParameterBarProps) {
  const extension = React.useContext(ParameterBarExtension);
  return (
    <div
      role="region"
      aria-label={ariaLabel}
      className={`al-param-bar${className ? ` ${className}` : ""}`}
    >
      <div className="al-param-bar__group">
        {parameters?.map((param) => (
          <div key={param.id} className="al-param-bar__item">
            <label htmlFor={`param-${param.id}`} className="al-param-bar__label">
              {param.label}
            </label>
            <ScrubbableNumber
              id={`param-${param.id}`}
              label={param.label}
              value={param.value}
              onChange={param.onChange}
              min={param.min}
              max={param.max}
              step={param.step}
              unit={param.unit}
              prefix={param.prefix}
              format={param.format}
              precision={param.precision}
            />
            {param.showSlider && param.min !== undefined && param.max !== undefined ? (
              <input
                type="range"
                className="al-param-bar__slider"
                aria-label={`${param.label} slider`}
                min={param.min}
                max={param.max}
                step={param.step ?? 1}
                value={param.value}
                onChange={(e) => param.onChange(Number(e.target.value))}
              />
            ) : null}
          </div>
        ))}
        {children}
      </div>

      {readouts && readouts.length > 0 ? (
        <div className="al-param-bar__readouts">
          {readouts.map((item) => (
            <div key={item.label} className="al-param-bar__readout">
              <span className="al-param-bar__readout-label">{item.label}</span>
              <span
                className="al-param-bar__readout-value"
                data-tone={item.tone ?? "default"}
              >
                {item.value}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {extension?.({ parameters, readouts, experiment })}
    </div>
  );
}
