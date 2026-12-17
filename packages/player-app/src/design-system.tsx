import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type DesignLanguage = "editorial" | "instrument" | "spatial";
export type ColorMode = "light" | "dark";

interface DesignSystemContextValue {
  design: DesignLanguage;
  mode: ColorMode;
  setDesign: (design: DesignLanguage) => void;
  setMode: (mode: ColorMode) => void;
  toggleMode: () => void;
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

function readInitialDesign(defaultDesign: DesignLanguage): DesignLanguage {
  if (typeof window === "undefined") return defaultDesign;
  const params = new URLSearchParams(window.location.search);
  const queryVal = params.get("design");
  if (queryVal && VALID_DESIGNS.has(queryVal)) {
    return queryVal as DesignLanguage;
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_DESIGN_KEY);
    if (stored && VALID_DESIGNS.has(stored)) {
      return stored as DesignLanguage;
    }
  } catch {
    // Storage unavailable
  }
  return defaultDesign;
}

function readInitialMode(defaultMode: ColorMode): ColorMode {
  if (typeof window === "undefined") return defaultMode;
  const params = new URLSearchParams(window.location.search);
  const queryVal = params.get("mode");
  if (queryVal && VALID_MODES.has(queryVal)) {
    return queryVal as ColorMode;
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_MODE_KEY);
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
  children,
}: {
  initialDesign?: DesignLanguage;
  initialMode?: ColorMode;
  children: React.ReactNode;
}) {
  const [design, setDesignState] = useState<DesignLanguage>(() =>
    readInitialDesign(initialDesign),
  );
  const [mode, setModeState] = useState<ColorMode>(() =>
    readInitialMode(initialMode),
  );

  const syncDomAndUrl = useCallback(
    (nextDesign: DesignLanguage, nextMode: ColorMode, updateUrl: boolean) => {
      if (typeof document !== "undefined") {
        document.documentElement.dataset.design = nextDesign;
        document.documentElement.dataset.mode = nextMode;
      }
      try {
        window.localStorage.setItem(STORAGE_DESIGN_KEY, nextDesign);
        window.localStorage.setItem(STORAGE_MODE_KEY, nextMode);
      } catch {
        // Ignore storage restrictions
      }
      if (updateUrl && typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("design", nextDesign);
        url.searchParams.set("mode", nextMode);
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    },
    [],
  );

  useEffect(() => {
    syncDomAndUrl(design, mode, false);
  }, [design, mode, syncDomAndUrl]);

  const setDesign = useCallback(
    (next: DesignLanguage) => {
      setDesignState(next);
      syncDomAndUrl(next, mode, true);
    },
    [mode, syncDomAndUrl],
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      if (isEditableTarget(event.target)) return;

      if (event.key === "1") {
        event.preventDefault();
        setDesign("editorial");
      } else if (event.key === "2") {
        event.preventDefault();
        setDesign("instrument");
      } else if (event.key === "3") {
        event.preventDefault();
        setDesign("spatial");
      } else if (event.key === "d" || event.key === "D") {
        event.preventDefault();
        toggleMode();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setDesign, toggleMode]);

  return (
    <DesignSystemContext.Provider
      value={{ design, mode, setDesign, setMode, toggleMode }}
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
