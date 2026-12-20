import type { DesignStudio } from "@atelier/schema";
import type { FaultSandboxState, RetrievalGateState } from "@atelier/ui-primitives";
import type { SpacedReviewItem } from "./spacedReview";

export type NodeMasteryStatus =
  | "unstarted"
  | "in-progress"
  | "mastered"
  | "pre-mastered";

export interface FeynmanTurnEntry {
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  providerLabel?: string;
}

export interface FeynmanBlockState {
  explanation: string;
  probeResponses: Record<number, string>;
  revealedProbes: number;
  checkedRubricIndices: number[];
  transcript?: FeynmanTurnEntry[];
}

export interface CalibrationProgress {
  completed: boolean;
  skipped: boolean;
  answers: Record<string, number>;
}

export interface CapstoneProgress {
  checkedRubricIndices: number[];
  notes: string;
}

export interface PersistedCourseState {
  version: 1;
  slug: string;
  updatedAt: string;
  studioOverride?: DesignStudio;
  autoAdaptStudio: boolean;
  showPrunedNodes: boolean;
  activeNodeId?: string;
  calibration: CalibrationProgress;
  mastery: Record<string, NodeMasteryStatus>;
  widgetParams: Record<string, Record<string, number>>;
  retrievalGates: Record<string, RetrievalGateState>;
  sandboxDrafts: Record<string, FaultSandboxState>;
  feynmanDrafts: Record<string, FeynmanBlockState>;
  capstone: CapstoneProgress;
  spacedReviews: Record<string, SpacedReviewItem>;
}

const STORAGE_PREFIX = "atelier.course.runtime.v1.";
const IDB_NAME = "atelier-learn-runtime";
const IDB_STORE = "courseState";
const IDB_VERSION = 1;

export function createEmptyCourseState(slug: string): PersistedCourseState {
  return {
    version: 1,
    slug,
    updatedAt: new Date(0).toISOString(),
    autoAdaptStudio: false,
    showPrunedNodes: false,
    calibration: {
      completed: false,
      skipped: false,
      answers: {},
    },
    mastery: {},
    widgetParams: {},
    retrievalGates: {},
    sandboxDrafts: {},
    feynmanDrafts: {},
    capstone: {
      checkedRubricIndices: [],
      notes: "",
    },
    spacedReviews: {},
  };
}

function storageKey(slug: string): string {
  return `${STORAGE_PREFIX}${slug}`;
}

export function normalizeCourseState(
  slug: string,
  raw: unknown,
): PersistedCourseState {
  const base = createEmptyCourseState(slug);
  if (!raw || typeof raw !== "object") return base;
  const record = raw as Partial<PersistedCourseState>;
  return {
    ...base,
    ...record,
    version: 1,
    slug,
    calibration: {
      ...base.calibration,
      ...(record.calibration ?? {}),
      answers: { ...(record.calibration?.answers ?? {}) },
    },
    mastery: { ...(record.mastery ?? {}) },
    widgetParams: { ...(record.widgetParams ?? {}) },
    retrievalGates: { ...(record.retrievalGates ?? {}) },
    sandboxDrafts: { ...(record.sandboxDrafts ?? {}) },
    feynmanDrafts: { ...(record.feynmanDrafts ?? {}) },
    capstone: {
      ...base.capstone,
      ...(record.capstone ?? {}),
      checkedRubricIndices: Array.isArray(record.capstone?.checkedRubricIndices)
        ? record.capstone.checkedRubricIndices
        : [],
    },
    spacedReviews: { ...(record.spacedReviews ?? {}) },
  };
}

export function loadCourseStateSync(slug: string): PersistedCourseState {
  if (typeof window === "undefined") return createEmptyCourseState(slug);
  try {
    const raw = window.localStorage.getItem(storageKey(slug));
    if (!raw) return createEmptyCourseState(slug);
    return normalizeCourseState(slug, JSON.parse(raw));
  } catch {
    return createEmptyCourseState(slug);
  }
}

function openCourseDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "slug" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadCourseStateFromIdb(
  slug: string,
): Promise<PersistedCourseState | null> {
  const db = await openCourseDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(slug);
      req.onsuccess = () => {
        resolve(req.result ? normalizeCourseState(slug, req.result) : null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export function saveCourseStateToWeb(state: PersistedCourseState): void {
  if (typeof window === "undefined") return;
  const stamped: PersistedCourseState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };

  try {
    window.localStorage.setItem(storageKey(state.slug), JSON.stringify(stamped));
  } catch {
    // Ignore quota or storage restriction errors
  }

  void openCourseDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(stamped);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
    }
  });
}

export function saveCourseState(state: PersistedCourseState): void {
  saveCourseStateToWeb(state);
}
