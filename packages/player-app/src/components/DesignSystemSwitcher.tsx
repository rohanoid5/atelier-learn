import React, { useEffect, useId, useRef, useState } from "react";
import { useDesignSystem, type DesignLanguage } from "../design-system";
import { STUDIO_META } from "../intake/studios";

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
  const { design, mode, setDesign, toggleMode, courseStudio } = useDesignSystem();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const popoverId = useId();

  const studioLocked = Boolean(
    courseStudio && !courseStudio.allowDynamicStudioSwitch,
  );

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPopoverOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [popoverOpen]);

  return (
    <nav
      ref={rootRef}
      className="al-switcher"
      aria-label="Design system switcher"
      data-testid="design-system-switcher"
    >
      <div className="al-switcher__brand" aria-hidden="true">
        <span className="al-switcher__brand-mark">ATELIER</span>
        <span className="al-switcher__brand-sep">//</span>
        <span className="al-switcher__brand-studio">
          {STUDIO_META[design].label}
        </span>
      </div>

      <div className="al-switcher__controls">
        <div className="al-switcher__group" role="group" aria-label="Design language">
          {DESIGN_OPTIONS.map((opt) => {
            const active = design === opt.id;
            const disabled = studioLocked && !active;
            return (
              <button
                key={opt.id}
                type="button"
                className="al-switcher__btn"
                data-active={active ? "true" : "false"}
                aria-pressed={active}
                disabled={disabled}
                title={
                  disabled
                    ? `Studio pinned to ${STUDIO_META[courseStudio!.preferredStudio].label} by course settings`
                    : `Switch to ${opt.label} (Hotkey ${opt.hotkey})`
                }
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
          className="al-switcher__btn al-switcher__btn--quiet"
          data-active={popoverOpen ? "true" : "false"}
          aria-expanded={popoverOpen}
          aria-haspopup="dialog"
          aria-controls={popoverId}
          title="Compare studio pros, cons, and auto-adapt settings"
          onClick={() => setPopoverOpen((prev) => !prev)}
        >
          <span>Pros/Cons</span>
          {courseStudio?.allowDynamicStudioSwitch && courseStudio.autoAdaptStudio ? (
            <span className="al-switcher__dot" aria-label="Auto-adapt enabled" />
          ) : null}
        </button>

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
      </div>

      {popoverOpen ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Studio Pros/Cons & Switch"
          className="al-studio-popover"
        >
          <div className="al-studio-popover__head">
            <div>
              <div className="al-studio-popover__kicker">STUDIO PROS/CONS &amp; SWITCH</div>
              <p className="al-studio-popover__sub">
                {studioLocked
                  ? `Pinned to ${STUDIO_META[courseStudio!.preferredStudio].label} by course author.`
                  : "Switch studios anytime without losing live parameters, answers, or code drafts."}
              </p>
            </div>
            <button
              type="button"
              className="al-studio-popover__close"
              aria-label="Close studio guide"
              onClick={() => setPopoverOpen(false)}
            >
              ×
            </button>
          </div>

          <div className="al-studio-popover__grid">
            {DESIGN_OPTIONS.map((opt) => {
              const meta = STUDIO_META[opt.id];
              const active = design === opt.id;
              const isPreferred = courseStudio?.preferredStudio === opt.id;
              const disabled = studioLocked && !active;

              return (
                <section
                  key={opt.id}
                  className="al-studio-popover__card"
                  data-active={active ? "true" : "false"}
                >
                  <div className="al-studio-popover__card-head">
                    <div className="al-studio-popover__card-title-wrap">
                      <kbd className="al-switcher__kbd">{opt.hotkey}</kbd>
                      <h3 className="al-studio-popover__card-title">{meta.label}</h3>
                      {isPreferred ? (
                        <span className="al-studio-popover__badge">Preferred</span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="al-studio-popover__switch-btn"
                      data-active={active ? "true" : "false"}
                      disabled={disabled || active}
                      onClick={() => {
                        setDesign(opt.id);
                        setPopoverOpen(false);
                      }}
                    >
                      {active ? "Active" : "Switch"}
                    </button>
                  </div>

                  <p className="al-studio-popover__tagline">{meta.tagline}</p>

                  <div className="al-studio-popover__lists">
                    <div>
                      <div className="al-studio-popover__list-label">PROS</div>
                      <ul className="al-studio-popover__list">
                        {meta.pros.map((pro) => (
                          <li key={pro}>{pro}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="al-studio-popover__list-label">CONS</div>
                      <ul className="al-studio-popover__list">
                        {meta.cons.map((con) => (
                          <li key={con}>{con}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="al-studio-popover__fit">
                    <strong>Best for:</strong> {meta.bestFit}
                  </div>
                </section>
              );
            })}
          </div>

          {courseStudio?.allowDynamicStudioSwitch ? (
            <label className="al-studio-popover__adapt">
              <input
                type="checkbox"
                checked={courseStudio.autoAdaptStudio}
                onChange={(e) => courseStudio.onToggleAutoAdapt(e.target.checked)}
              />
              <span>
                <strong>Auto-Adapt Studio to Activity</strong>
                <span className="al-studio-popover__adapt-hint">
                  Offer one-click jumps to Precision Instrument in Fault Sandboxes and
                  Spatial Studio when opening the prerequisite map.
                </span>
              </span>
            </label>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}
