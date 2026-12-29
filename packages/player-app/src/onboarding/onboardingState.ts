import { useSyncExternalStore } from "react";
import { getFlag } from "../flags";
import { scopedKey } from "../platform/profileScope";
import { isDesktopRuntime } from "../platform/runtime";
import { getStorageAdapter } from "../platform/storage";

export type OnboardingStepId = "provider" | "sources" | "look-around" | "create";

export interface OnboardingState {
  version: number;
  /** Label of the provider that last passed a connection test. */
  verifiedProvider: string | null;
  completedSteps: OnboardingStepId[];
  dismissedAt: string | null;
  tourDoneAt: string | null;
}

/** Sources are optional, so they never hold back completion. */
export function requiredSteps(): OnboardingStepId[] {
  return isDesktopRuntime() ? ["provider", "look-around", "create"] : ["look-around", "create"];
}

const WEB_ONBOARDING_KEY = "atelier.onboarding.v1";

const EMPTY_STATE: OnboardingState = {
  version: 1,
  verifiedProvider: null,
  completedSteps: [],
  dismissedAt: null,
  tourDoneAt: null,
};

let state: OnboardingState = EMPTY_STATE;
/** False until the setup page has been shown once in this profile. */
let seen = false;
const listeners = new Set<() => void>();

function publish(next: OnboardingState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function initializeOnboarding(saved: Partial<OnboardingState> | null): void {
  seen = saved !== null;
  publish({ ...EMPTY_STATE, ...saved });
}

export function loadWebOnboarding(): Partial<OnboardingState> | null {
  try {
    const raw = window.localStorage.getItem(scopedKey(WEB_ONBOARDING_KEY));
    return raw ? (JSON.parse(raw) as Partial<OnboardingState>) : null;
  } catch {
    return null;
  }
}

async function persist(next: OnboardingState): Promise<void> {
  if (isDesktopRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("save_onboarding_state", { state: next });
    return;
  }
  window.localStorage.setItem(scopedKey(WEB_ONBOARDING_KEY), JSON.stringify(next));
}

export function updateOnboarding(patch: Partial<OnboardingState>): void {
  seen = true;
  publish({ ...state, ...patch });
  void persist(state).catch((err: unknown) => {
    console.warn("Could not save setup progress", err);
  });
}

export function completeOnboardingStep(step: OnboardingStepId): void {
  if (state.completedSteps.includes(step)) return;
  updateOnboarding({ completedSteps: [...state.completedSteps, step] });
}

export function useOnboarding(): OnboardingState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}

export function isOnboardingComplete(current: OnboardingState): boolean {
  return requiredSteps().every((step) => current.completedSteps.includes(step));
}

/**
 * True only for a desktop profile with no trace of earlier use. Progress on a sample
 * course counts as use, which is why the course catalog is checked as well.
 */
export async function isFirstRun(hasExistingSetup: boolean): Promise<boolean> {
  if (!isDesktopRuntime() || getFlag("onboarding") !== "on") return false;
  if (seen || hasExistingSetup) return false;
  const catalog = await getStorageAdapter()
    .listCourseCatalog()
    .catch(() => []);
  return catalog.length === 0;
}

export async function resetOnboarding(): Promise<void> {
  if (isDesktopRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("reset_onboarding_state");
  } else {
    window.localStorage.removeItem(scopedKey(WEB_ONBOARDING_KEY));
  }
  initializeOnboarding(null);
}
