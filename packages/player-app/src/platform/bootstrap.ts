import {
  EMPTY_FLAG_STATE,
  initializeFlags,
  loadWebFlagState,
  type FlagState,
  type ReleaseChannel,
} from "../flags";
import {
  initializeOnboarding,
  isFirstRun,
  loadWebOnboarding,
  updateOnboarding,
  type OnboardingState,
} from "../onboarding/onboardingState";
import { setActiveProfile, type DataProfile } from "./profileScope";
import { isDesktopRuntime, isStaticSiteMode } from "./runtime";

/** Set by vite.config.ts. False in release bundles, which drop the debug page entirely. */
export const DEBUG_TOOLS = import.meta.env.VITE_DEBUG_TOOLS === "true";

interface AppBootstrap {
  channel: ReleaseChannel;
  debugBuild: boolean;
  profile: DataProfile;
  flags: FlagState;
  onboarding: Partial<OnboardingState> | null;
  hasExistingSetup: boolean;
}

const SAFE_BOOTSTRAP: AppBootstrap = {
  channel: "stable",
  debugBuild: false,
  profile: "real",
  flags: EMPTY_FLAG_STATE,
  onboarding: null,
  hasExistingSetup: true,
};

async function readBootstrap(): Promise<AppBootstrap> {
  if (isStaticSiteMode()) return SAFE_BOOTSTRAP;
  if (isDesktopRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<AppBootstrap>("get_app_bootstrap");
  }
  return {
    channel: DEBUG_TOOLS ? "dev" : "stable",
    debugBuild: DEBUG_TOOLS,
    profile: "real",
    flags: DEBUG_TOOLS ? loadWebFlagState(window.location.search) : EMPTY_FLAG_STATE,
    onboarding: loadWebOnboarding(),
    hasExistingSetup: true,
  };
}

let debugPageEnabled = false;

export function isDebugPageEnabled(): boolean {
  return debugPageEnabled;
}

/**
 * Loads the profile and flags before the first render, so no component reads storage or
 * a flag too early. Resolves to the route to open first, if it is not the current one.
 */
export async function initializeApp(): Promise<{ firstRoute: string | null }> {
  let boot = SAFE_BOOTSTRAP;
  try {
    boot = await readBootstrap();
  } catch (err) {
    console.error("Could not load app settings; using release defaults.", err);
  }
  debugPageEnabled = DEBUG_TOOLS && boot.debugBuild;
  setActiveProfile(boot.profile);
  initializeFlags(boot.channel, boot.flags);
  initializeOnboarding(boot.onboarding);

  if (!(await isFirstRun(boot.hasExistingSetup))) return { firstRoute: null };
  // Saved now, so closing the app halfway does not reopen setup on every launch.
  updateOnboarding({});
  return { firstRoute: "/welcome" };
}
