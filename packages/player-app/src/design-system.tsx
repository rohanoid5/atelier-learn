import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { DesignStudio } from "@atelier/schema";
import {
  getCurrentSearchParams,
  updateCurrentSearchParams,
} from "./platform/router";
import { scopedKey } from "./platform/profileScope";

export type DesignLanguage = DesignStudio;
export type ColorMode = "light" | "dark";

export interface CourseStudioControls {
  preferredStudio: DesignLanguage;
  allowDynamicStudioSwitch: boolean;
  autoAdaptStudio: boolean;
  onToggleAutoAdapt: (enabled: boolean) => void;
  onStudioChange?: (studio: DesignLanguage) => void;
}

interface DesignSystemContextValue {
  design: DesignLanguage;
  mode: ColorMode;
  setDesign: (design: DesignLanguage) => void;
  setMode: (mode: ColorMode) => void;
  toggleMode: () => void;
  courseStudio: CourseStudioControls | null;
  setCourseStudio: (controls: CourseStudioControls | null) => void;
  initializeCourseDesign: (design: DesignLanguage) => void;
}

const VALID_DESIGNS: ReadonlySet<string> = new Set<DesignLanguage>([
  "editorial",
  "instrument",
  "spatial",
]);
const VALID_MODES: ReadonlySet<string> = new Set<ColorMode>(["light", "dark"]);

const STORAGE_DESIGN_KEY = "atelier.design";
const STORAGE_MODE_KEY = "atelier.mode";

const DesignSystemContext = createContext<DesignSystemContextValue | null>(null);

export function readUrlStudioParam(): DesignLanguage | null {
  if (typeof window === "undefined") return null;
  const params = getCurrentSearchParams();
  const studioVal = params.get("studio");
  if (studioVal && VALID_DESIGNS.has(studioVal)) {
    return studioVal as DesignLanguage;
  }
  const designVal = params.get("design");
  if (designVal && VALID_DESIGNS.has(designVal)) {
    return designVal as DesignLanguage;
  }
  return null;
}

function readInitialDesign(defaultDesign: DesignLanguage, persist: boolean): DesignLanguage {
  if (typeof window === "undefined") return defaultDesign;
  const queryVal = readUrlStudioParam();
  if (queryVal) {
    return queryVal;
  }
  if (!persist) return defaultDesign;
  try {
    const stored = window.localStorage.getItem(scopedKey(STORAGE_DESIGN_KEY));
    if (stored && VALID_DESIGNS.has(stored)) {
      return stored as DesignLanguage;
    }
  } catch {
    // Storage unavailable
  }
  return defaultDesign;
}

function readInitialMode(defaultMode: ColorMode, persist: boolean): ColorMode {
  if (typeof window === "undefined") return defaultMode;
  const params = getCurrentSearchParams();
  const queryVal = params.get("mode");
  if (queryVal && VALID_MODES.has(queryVal)) {
    return queryVal as ColorMode;
  }
  if (!persist) return defaultMode;
  try {
    const stored = window.localStorage.getItem(scopedKey(STORAGE_MODE_KEY));
    if (stored && VALID_MODES.has(stored)) {
      return stored as ColorMode;
    }
  } catch {
    // Storage unavailable
  }
  return defaultMode;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function DesignSystemProvider({
  initialDesign = "editorial",
  initialMode = "light",
  persist = true,
  hotkeys = true,
  modeHotkeys = true,
  children,
}: {
  initialDesign?: DesignLanguage;
  initialMode?: ColorMode;
  /** When false, never read/write localStorage or the URL (used by embedded preview frames). */
  persist?: boolean;
  hotkeys?: boolean;
  /** When false, disables 1/2/3 workshop layout hotkeys (used on non-studio app routes). */
  modeHotkeys?: boolean;
  children: React.ReactNode;
}) {
  const [design, setDesignState] = useState<DesignLanguage>(() =>
    readInitialDesign(initialDesign, persist),
  );
  const [mode, setModeState] = useState<ColorMode>(() =>
    readInitialMode(initialMode, persist),
  );
  const [courseStudio, setCourseStudio] = useState<CourseStudioControls | null>(null);

  const syncDomAndUrl = useCallback(
    (
      nextDesign: DesignLanguage,
      nextMode: ColorMode,
      updateUrl: boolean,
      writeGlobalStorage = true,
    ) => {
      if (typeof document !== "undefined") {
        document.documentElement.dataset.design = nextDesign;
        document.documentElement.dataset.mode = nextMode;
      }
      if (!persist) return;
      if (writeGlobalStorage) {
        try {
          window.localStorage.setItem(scopedKey(STORAGE_DESIGN_KEY), nextDesign);
          window.localStorage.setItem(scopedKey(STORAGE_MODE_KEY), nextMode);
        } catch {
          // Ignore storage restrictions
        }
      }
      if (updateUrl && typeof window !== "undefined") {
        updateCurrentSearchParams((params, pathname) => {
          if (pathname.startsWith("/course/") || params.has("studio")) {
            params.set("studio", nextDesign);
            params.delete("design");
          } else {
            params.set("design", nextDesign);
          }
          params.set("mode", nextMode);
        });
      }
    },
    [persist],
  );

  useEffect(() => {
    syncDomAndUrl(design, mode, false, false);
  }, [design, mode, syncDomAndUrl]);

  const initializeCourseDesign = useCallback(
    (next: DesignLanguage) => {
      setDesignState(next);
      syncDomAndUrl(next, mode, false, false);
    },
    [mode, syncDomAndUrl],
  );

  const setDesign = useCallback(
    (next: DesignLanguage) => {
      if (courseStudio && !courseStudio.allowDynamicStudioSwitch) {
        return;
      }
      setDesignState(next);
      syncDomAndUrl(next, mode, true);
      courseStudio?.onStudioChange?.(next);
    },
    [courseStudio, mode, syncDomAndUrl],
  );

  const setMode = useCallback(
    (next: ColorMode) => {
      setModeState(next);
      syncDomAndUrl(design, next, true);
    },
    [design, syncDomAndUrl],
  );

  const toggleMode = useCallback(() => {
    setModeState((prev) => {
      const next: ColorMode = prev === "light" ? "dark" : "light";
      syncDomAndUrl(design, next, true);
      return next;
    });
  }, [design, syncDomAndUrl]);

  useEffect(() => {
    if (!hotkeys) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      if (isEditableTarget(event.target)) return;

      const studioLocked = Boolean(
        !modeHotkeys || (courseStudio && !courseStudio.allowDynamicStudioSwitch),
      );
      if (event.key === "1" && !studioLocked) {
        event.preventDefault();
        setDesign("editorial");
      } else if (event.key === "2" && !studioLocked) {
        event.preventDefault();
        setDesign("instrument");
      } else if (event.key === "3" && !studioLocked) {
        event.preventDefault();
        setDesign("spatial");
      } else if (event.key === "d" || event.key === "D") {
        event.preventDefault();
        toggleMode();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [courseStudio, hotkeys, modeHotkeys, setDesign, toggleMode]);

  return (
    <DesignSystemContext.Provider
      value={{
        design,
        mode,
        setDesign,
        setMode,
        toggleMode,
        courseStudio,
        setCourseStudio,
        initializeCourseDesign,
      }}
    >
      {children}
    </DesignSystemContext.Provider>
  );
}

export function useDesignSystem(): DesignSystemContextValue {
  const ctx = useContext(DesignSystemContext);
  if (!ctx) {
    throw new Error("useDesignSystem must be used inside DesignSystemProvider");
  }
  return ctx;
}
