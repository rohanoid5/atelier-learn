import React from "react";
import { useDesignSystem, type DesignLanguage } from "../design-system";

const DESIGN_OPTIONS: Array<{
  id: DesignLanguage;
  label: string;
  hotkey: string;
}> = [
  { id: "editorial", label: "Editorial", hotkey: "1" },
  { id: "instrument", label: "Instrument", hotkey: "2" },
  { id: "spatial", label: "Spatial", hotkey: "3" },
];

export function DesignSystemSwitcher() {
  const { design, mode, setDesign, toggleMode } = useDesignSystem();

  return (
    <nav
      className="al-switcher"
      aria-label="Design system switcher"
      data-testid="design-system-switcher"
    >
      <div className="al-switcher__group" role="group" aria-label="Design language">
        {DESIGN_OPTIONS.map((opt) => {
          const active = design === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className="al-switcher__btn"
              data-active={active ? "true" : "false"}
              aria-pressed={active}
              title={`Switch to ${opt.label} (Hotkey ${opt.hotkey})`}
              onClick={() => setDesign(opt.id)}
            >
              <kbd className="al-switcher__kbd">{opt.hotkey}</kbd>
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      <span className="al-switcher__divider" aria-hidden="true" />

      <button
        type="button"
        className="al-switcher__btn al-switcher__btn--mode"
        aria-pressed={mode === "dark"}
        aria-label={`Switch to ${mode === "light" ? "dark" : "light"} mode (Hotkey D)`}
        title="Toggle Light/Dark mode (Hotkey D)"
        onClick={toggleMode}
      >
        <kbd className="al-switcher__kbd">D</kbd>
        <span>{mode === "light" ? "Light" : "Dark"}</span>
      </button>
    </nav>
  );
}
