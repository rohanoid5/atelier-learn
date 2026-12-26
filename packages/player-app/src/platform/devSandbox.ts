import { SANDBOX_KEY_PREFIX } from "./profileScope";
import { SANDBOX_DATABASE_URL } from "./storage";

/** Children first, because they reference `courses`. */
const LEARNER_TABLES = [
  "mastery_progress",
  "sandbox_drafts",
  "spaced_reviews",
  "book_progress",
  "courses",
] as const;

function clearSandboxWebStorage(): Promise<void> {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith(SANDBOX_KEY_PREFIX)) window.localStorage.removeItem(key);
  }
  return new Promise((resolve) => {
    const request = window.indexedDB.deleteDatabase(
      `${SANDBOX_KEY_PREFIX}atelier-learn-runtime`,
    );
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

async function switchProfile(profile: "real" | "sandbox"): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("set_dev_profile", { profile });
  // A full reload drops every in-memory cache that belongs to the other profile.
  window.location.replace("/");
}

/** Clears the sandbox and opens it. The profile switches last, so a failure leaves real data open. */
export async function startFreshInstall(): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("reset_dev_sandbox");
  const { default: Database } = await import("@tauri-apps/plugin-sql");
  const db = await Database.load(SANDBOX_DATABASE_URL);
  for (const table of LEARNER_TABLES) {
    await db.execute(`DELETE FROM ${table}`);
  }
  await clearSandboxWebStorage();
  await switchProfile("sandbox");
}

export function reopenSandbox(): Promise<void> {
  return switchProfile("sandbox");
}

export function restoreRealProfile(): Promise<void> {
  return switchProfile("real");
}
