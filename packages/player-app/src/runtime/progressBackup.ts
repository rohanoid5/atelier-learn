import { getStorageAdapter } from "../platform/storage";
import {
  normalizeCourseState,
  type PersistedCourseState,
} from "./persistence";

export interface ProgressBackupBundle {
  version: 1;
  exportedAt: string;
  courses: Record<string, PersistedCourseState>;
}

export async function buildProgressBackupBundle(
  slugs: string[],
): Promise<ProgressBackupBundle> {
  const storage = getStorageAdapter();
  const courses: Record<string, PersistedCourseState> = {};

  for (const slug of slugs) {
    const state = await storage.loadCourseState(slug).catch(() => null);
    if (!state) continue;
    const hasData =
      Object.keys(state.mastery).length > 0 ||
      Object.keys(state.lessonNotes).length > 0 ||
      Object.keys(state.spacedReviews).length > 0 ||
      Object.keys(state.retrievalGates).length > 0 ||
      Object.keys(state.sandboxDrafts).length > 0 ||
      Object.keys(state.teachBackDrafts).length > 0 ||
      Object.keys(state.savedBonusBlocks).length > 0 ||
      Object.keys(state.projectWorkspaces).length > 0 ||
      Object.values(state.chapterCalibration).some((c) => c.completed) ||
      state.learnerProfile.misconceptions.length > 0 ||
      state.learnerProfile.masteredConcepts.length > 0 ||
      state.calibration.completed ||
      state.capstone.checkedRubricIndices.length > 0 ||
      state.capstone.notes.trim().length > 0;
    if (hasData) {
      courses[slug] = state;
    }
  }

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    courses,
  };
}

export function triggerProgressJsonDownload(bundle: ProgressBackupBundle): void {
  const json = `${JSON.stringify(bundle, null, 2)}\n`;
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const dateStamp = bundle.exportedAt.slice(0, 10);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `atelier-progress-${dateStamp}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importProgressBackupJson(rawText: string): Promise<{
  importedSlugs: string[];
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Invalid JSON file — expected an Atelier progress backup.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid progress backup payload.");
  }

  const record = parsed as Partial<ProgressBackupBundle>;
  if (record.version !== 1 || !record.courses || typeof record.courses !== "object") {
    throw new Error(
      "Unsupported progress backup format (expected version 1 with a courses map).",
    );
  }

  const storage = getStorageAdapter();
  const importedSlugs: string[] = [];
  const safeSlugRe = /^[a-z0-9-]+$/;

  for (const [slug, rawState] of Object.entries(record.courses)) {
    if (!safeSlugRe.test(slug)) continue;
    const normalized = normalizeCourseState(slug, rawState);
    await storage.saveCourseState(normalized);
    importedSlugs.push(slug);
  }

  if (importedSlugs.length === 0) {
    throw new Error("No valid course progress entries found in backup file.");
  }

  return { importedSlugs };
}
