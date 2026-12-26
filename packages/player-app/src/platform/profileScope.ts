export type DataProfile = "real" | "sandbox";

export const SANDBOX_KEY_PREFIX = "sandbox:";

let activeProfile: DataProfile = "real";

/** Set once from the bootstrap, before anything reads browser storage. */
export function setActiveProfile(profile: DataProfile): void {
  activeProfile = profile;
}

export function getActiveProfile(): DataProfile {
  return activeProfile;
}

/** Every localStorage key and IndexedDB name that holds learner data goes through this. */
export function scopedKey(key: string): string {
  return activeProfile === "sandbox" ? `${SANDBOX_KEY_PREFIX}${key}` : key;
}
