import React, { useEffect, useId, useRef, useState } from "react";
import { useDesignSystem, type DesignLanguage } from "../design-system";
import { clearDraft } from "../intake/request";
import { useFlag } from "../flags";
import { STUDIO_META } from "../intake/studios";
import { formatRouteHref, getActiveProfile } from "../platform";
import { isDebugPageEnabled } from "../platform/bootstrap";

const DESIGN_OPTIONS: Array<{
  id: DesignLanguage;
  label: string;
  hotkey: string;
}> = [
  { id: "editorial", label: "Editorial", hotkey: "1" },
  { id: "instrument", label: "Instrument", hotkey: "2" },
  { id: "spatial", label: "Spatial", hotkey: "3" },
];

function AtelierLogoMark() {
  return (
    <svg
      className="al-brand__mark"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="22"
        height="22"
        rx="5"
        fill="var(--ink-primary)"
      />
      <path
        d="M6.8 18.8L12 7.4l5.2 11.4h-2.3l-1.05-2.45h-3.7L9.1 18.8H6.8zm3.95-4.45h2.5L12 11.45l-1.25 2.9z"
        fill="var(--surface-canvas)"
      />
      <circle cx="12" cy="5.6" r="1.25" fill="var(--accent-interactive)" />
    </svg>
  );
}

export function DesignSystemSwitcher({
  showModeControls = true,
  pathname = "/",
  navigate,
  authoringEnabled = true,
}: {
  showModeControls?: boolean;
  pathname?: string;
  navigate?: (path: string) => void;
  authoringEnabled?: boolean;
}) {
  const { design, mode, setDesign, toggleMode, courseStudio } = useDesignSystem();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const popoverId = useId();

  const studioLocked = Boolean(
    courseStudio && !courseStudio.allowDynamicStudioSwitch,
  );

  useEffect(() => {
    if (!showModeControls && popoverOpen) {
      setPopoverOpen(false);
    }
  }, [popoverOpen, showModeControls]);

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

  const isLibraryActive = pathname === "/";
  const isNewActive = pathname === "/new";
  const preserveDraft = useFlag("first-five-minutes") === "on";
  const guided = useFlag("guided-workshops") === "on";

  useEffect(() => {
    const bar = rootRef.current;
    if (!guided || !showModeControls || !bar || typeof ResizeObserver === "undefined") return;
    // Mobile workshop controls can wrap onto multiple rows.
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty("--al-topbar-h", `${bar.offsetHeight}px`);
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--al-topbar-h");
    };
  }, [guided, showModeControls]);
  const isSettingsActive =
    pathname === "/settings" ||
    pathname === "/settings/mcp" ||
    pathname === "/settings/ai-provider";

  return (
    <nav
      ref={rootRef}
      className="al-switcher"
      data-surface={showModeControls ? "workshop" : "app-shell"}
      aria-label={
        showModeControls ? "Design system switcher" : "Atelier navigation"
      }
      data-testid="design-system-switcher"
    >
      <div className="al-switcher__left">
        {navigate ? (
          <a
            href={formatRouteHref("/")}
            className="al-brand"
            aria-label="Atelier Learn"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
          >
            <AtelierLogoMark />
            <span className="al-brand__name">Atelier Learn</span>
          </a>
        ) : (
          <span className="al-brand">
            <AtelierLogoMark />
            <span className="al-brand__name">Atelier Learn</span>
          </span>
        )}

        {showModeControls ? (
          <span className="al-switcher__context" aria-hidden="true">
            <span className="al-switcher__brand-sep">/</span>
            <span className="al-switcher__brand-studio">
              {STUDIO_META[design].label}
            </span>
          </span>
        ) : navigate && authoringEnabled ? (
          <div className="al-appnav" role="group" aria-label="Primary sections">
            <a
              href={formatRouteHref("/")}
              className="al-appnav__link"
              data-active={isLibraryActive ? "true" : "false"}
              aria-current={isLibraryActive ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
            >
              Library
            </a>
            <a
              href={formatRouteHref("/new")}
              className="al-appnav__link"
              data-tour="new-course"
              data-active={isNewActive ? "true" : "false"}
              aria-current={isNewActive ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (!preserveDraft) clearDraft();
                navigate("/new");
              }}
            >
              New Course
            </a>
            <a
              href={formatRouteHref("/settings")}
              className="al-appnav__link"
              data-active={isSettingsActive ? "true" : "false"}
              aria-current={isSettingsActive ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault();
                navigate("/settings");
              }}
            >
              Settings
            </a>
          </div>
        ) : null}
        {navigate && isDebugPageEnabled() ? (
          <a
            href={formatRouteHref("/debug")}
            className="al-debug-link"
            data-sandbox={getActiveProfile() === "sandbox" ? "true" : "false"}
            aria-current={pathname === "/debug" ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate("/debug");
            }}
          >
            {getActiveProfile() === "sandbox" ? "Sandbox" : "Debug"}
          </a>
        ) : null}
      </div>

      <div className="al-switcher__controls">
        {showModeControls ? (
          <>
            <div
              className="al-switcher__group"
              role="group"
              data-tour="layout-switch"
              aria-label="Design language"
            >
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
              {courseStudio?.allowDynamicStudioSwitch &&
              courseStudio.autoAdaptStudio ? (
                <span
                  className="al-switcher__dot"
                  aria-label="Auto-adapt enabled"
                />
              ) : null}
            </button>

            <span className="al-switcher__divider" aria-hidden="true" />
          </>
        ) : null}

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

      {showModeControls && popoverOpen ? (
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
