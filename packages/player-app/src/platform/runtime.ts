import { isTauri } from "@tauri-apps/api/core";

export type AppTarget = "desktop" | "static-site";

export interface PlatformOverrides {
  appTarget?: AppTarget;
  isTauri?: boolean;
}

let testOverrides: PlatformOverrides | null = null;

/** Test-only hook to deterministically exercise desktop, browser-dev, and static-site modes. */
export function setPlatformOverridesForTest(
  overrides: PlatformOverrides | null,
): void {
  testOverrides = overrides;
}

export function getAppTarget(): AppTarget {
  if (testOverrides?.appTarget) {
    return testOverrides.appTarget;
  }
  const envTarget =
    typeof import.meta !== "undefined" && import.meta.env
      ? import.meta.env.VITE_APP_TARGET
      : undefined;
  return envTarget === "static-site" ? "static-site" : "desktop";
}

export function isStaticSiteMode(): boolean {
  return getAppTarget() === "static-site";
}

export function isTauriRuntime(): boolean {
  if (typeof testOverrides?.isTauri === "boolean") {
    return testOverrides.isTauri;
  }
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return isTauri();
  } catch {
    return false;
  }
}

/** True only when running inside the Tauri v2 Desktop Authoring Studio shell. */
export function isDesktopRuntime(): boolean {
  return !isStaticSiteMode() && isTauriRuntime();
}

/** True when authoring routes (/new, /settings) should be exposed. */
export function isAuthoringEnabled(): boolean {
  return !isStaticSiteMode();
}
