import { useSyncExternalStore } from "react";
import { isDesktopRuntime, isStaticSiteMode } from "../platform/runtime";
import registry from "./flags.json";

export type ReleaseChannel = "dev" | "beta" | "stable";
export type FlagKey = keyof typeof registry;

export interface FlagDefinition {
  description: string;
  kind: "release" | "experiment" | "debug";
  variants: string[];
  defaults: Record<ReleaseChannel, string>;
  labs: boolean;
  addedIn: string;
  removeBy?: string;
}

export interface FlagState {
  overrides: Record<string, string>;
  labs: string[];
}

export interface ResolvedFlag {
  value: string;
  source: "override" | "labs" | "default";
}

export const FLAGS: Record<FlagKey, FlagDefinition> = registry as Record<
  FlagKey,
  FlagDefinition
>;
export const FLAG_KEYS = Object.keys(registry) as FlagKey[];

export const EMPTY_FLAG_STATE: FlagState = { overrides: {}, labs: [] };

/** Debug override, then Labs opt-in, then the channel default. Mirrors `resolve_flag` in Rust. */
export function resolveFlag(
  key: string,
  flag: FlagDefinition,
  channel: ReleaseChannel,
  state: FlagState,
): ResolvedFlag {
  const override = state.overrides[key];
  if (override !== undefined && flag.variants.includes(override)) {
    return { value: override, source: "override" };
  }
  if (flag.labs && state.labs.includes(key)) {
    return { value: "on", source: "labs" };
  }
  return { value: flag.defaults[channel], source: "default" };
}

// Stable defaults until the bootstrap arrives, so a failed start never exposes unfinished work.
let channel: ReleaseChannel = "stable";
let flagState: FlagState = EMPTY_FLAG_STATE;
const listeners = new Set<() => void>();

function publish(next: FlagState): void {
  flagState = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function initializeFlags(nextChannel: ReleaseChannel, state: FlagState): void {
  channel = nextChannel;
  publish(state);
}

export function getReleaseChannel(): ReleaseChannel {
  return channel;
}

export function getFlagDetails(key: FlagKey): ResolvedFlag {
  return resolveFlag(key, FLAGS[key], channel, flagState);
}

export function getFlag(key: FlagKey): string {
  return getFlagDetails(key).value;
}

export function useFlag(key: FlagKey): string {
  return useSyncExternalStore(
    subscribe,
    () => getFlag(key),
    () => getFlag(key),
  );
}

export function useFlagState(): FlagState {
  return useSyncExternalStore(
    subscribe,
    () => flagState,
    () => flagState,
  );
}

/** Flags a user of this build can turn on themselves. */
export function availableLabs(): FlagKey[] {
  return FLAG_KEYS.filter(
    (key) => FLAGS[key].labs && FLAGS[key].defaults[channel] === "off",
  );
}

const WEB_FLAGS_KEY = "atelier.flags.v1";
const URL_FLAG_PREFIX = "ff_";

/** Browser dev only: saved flags plus one-off `?ff_<key>=<variant>` values from the URL. */
export function loadWebFlagState(search: string): FlagState {
  if (isStaticSiteMode()) return EMPTY_FLAG_STATE;
  let saved: Partial<FlagState> = {};
  try {
    saved = JSON.parse(window.localStorage.getItem(WEB_FLAGS_KEY) ?? "{}") as Partial<FlagState>;
  } catch {
    // Unreadable flags fall back to defaults
  }
  const overrides = { ...saved.overrides };
  for (const [name, value] of new URLSearchParams(search)) {
    if (name.startsWith(URL_FLAG_PREFIX)) {
      overrides[name.slice(URL_FLAG_PREFIX.length)] = value;
    }
  }
  return { overrides, labs: saved.labs ?? [] };
}

function saveWebFlagState(next: FlagState): FlagState {
  try {
    window.localStorage.setItem(WEB_FLAGS_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable: the change lasts until reload
  }
  return next;
}

async function invokeFlagCommand(
  command: string,
  args?: Record<string, unknown>,
): Promise<FlagState> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<FlagState>(command, args);
}

/** `null` removes the override. Desktop rejects this outside debug builds. */
export async function setFlagOverride(key: FlagKey, variant: string | null): Promise<void> {
  if (isDesktopRuntime()) {
    publish(await invokeFlagCommand("set_flag_override", { key, variant }));
    return;
  }
  const overrides = { ...flagState.overrides };
  if (variant === null) delete overrides[key];
  else overrides[key] = variant;
  publish(saveWebFlagState({ ...flagState, overrides }));
}

export async function clearFlagOverrides(): Promise<void> {
  publish(
    isDesktopRuntime()
      ? await invokeFlagCommand("clear_flag_overrides")
      : saveWebFlagState({ ...flagState, overrides: {} }),
  );
}

export async function setLabsOptIn(key: FlagKey, enabled: boolean): Promise<void> {
  if (isDesktopRuntime()) {
    publish(await invokeFlagCommand("set_labs_flag", { key, enabled }));
    return;
  }
  const labs = flagState.labs.filter((k) => k !== key);
  publish(saveWebFlagState({ ...flagState, labs: enabled ? [...labs, key] : labs }));
}
