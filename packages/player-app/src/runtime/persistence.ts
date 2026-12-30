import {
  LessonBlockSchema,
  type DesignStudio,
  type LessonBlock,
} from "@atelier/schema";
import type {
  DesignDrillState,
  ExerciseSetState,
  FaultSandboxState,
  RetrievalGateState,
} from "@atelier/ui-primitives";
import { scopedKey } from "../platform/profileScope";
import type { SpacedReviewItem } from "./spacedReview";

export type NodeMasteryStatus =
  | "unstarted"
  | "in-progress"
  | "completed"
  | "mastered"
  | "pre-mastered";

export interface TeachBackTurnEntry {
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  providerLabel?: string;
}

export interface TeachBackBlockState {
  explanation: string;
  probeResponses: Record<number, string>;
  revealedProbes: number;
  checkedRubricIndices: number[];
  transcript?: TeachBackTurnEntry[];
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

export type AllowlistedTestRunner =
  | "pytest"
  | "vitest"
  | "cargo-test"
  | "go-test"
  | "npm-test";

export interface ProjectTestRunRecord {
  runner: AllowlistedTestRunner;
  commandLabel: string;
  passed: boolean;
  exitCode: number | null;
  output: string;
  durationMs: number;
  ranAt: string;
}

export interface ProjectAuditFinding {
  category: "rubric" | "complexity" | "edge-case" | "correctness";
  severity: "pass" | "warn" | "fail";
  title: string;
  detail: string;
}

export interface ProjectAuditRecord {
  summary: string;
  verdict: "ready" | "needs-work" | "incomplete";
  findings: ProjectAuditFinding[];
  rubricCoverage: Array<{ criterion: string; met: boolean; note: string }>;
  providerLabel: string;
  diffStat: string;
  auditedAt: string;
}

export interface ProjectMilestoneProgress {
  appliedLessonId?: string;
  completed: boolean;
  checkedAcceptanceIndices: number[];
  checkedRubricIndices: number[];
  notes: string;
  lastTestRun?: ProjectTestRunRecord;
  lastAudit?: ProjectAuditRecord;
}

export interface ProjectWorkspaceState {
  localPath?: string;
  preferredRunner?: AllowlistedTestRunner;
  scaffoldTemplate?: AllowlistedTestRunner;
  activeMilestoneId?: string;
  notes: string;
  milestoneResults: Record<string, ProjectMilestoneProgress>;
}

export type ExplanationDepth = "concise" | "balanced" | "in-depth";

/** What the learner has told or shown the compiler about themselves, per book. */
export interface LearnerProfile {
  masteredConcepts: string[];
  misconceptions: string[];
  explanationDepth: ExplanationDepth;
}

export interface ExperimentSnapshot {
  params: Record<string, number>;
  readouts: Record<string, string>;
}

export interface ExperimentPrediction {
  baseline: ExperimentSnapshot;
  metric: string;
  expectChange: boolean;
}

export interface LessonNotes {
  confidence?: "low" | "medium" | "high";
  practiceFocus?: "reinforce" | "stretch";
  dismissedTips?: string[];
  failureStreak?: number;
  step?: string;
  reflection?: string;
  prediction?: ExperimentPrediction;
  comparisons?: Array<ExperimentPrediction & { result: ExperimentSnapshot; note: string }>;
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
  teachBackDrafts: Record<string, TeachBackBlockState>;
  workedExampleSteps: Record<string, number>;
  exerciseSets: Record<string, ExerciseSetState>;
  designDrills: Record<string, DesignDrillState>;
  /** Node keys hold guide progress and reflections; widget block keys hold experiments. */
  lessonNotes: Record<string, LessonNotes>;
  capstone: CapstoneProgress;
  spacedReviews: Record<string, SpacedReviewItem>;
  /** Books only: the chapter that was open last. */
  activeChapterId?: string;
  /** Books only: calibration runs once per chapter instead of once per course. */
  chapterCalibration: Record<string, CalibrationProgress>;
  learnerProfile: LearnerProfile;
  /** Generated exercises saved into a lesson, keyed by `chapterId::nodeId`. */
  savedBonusBlocks: Record<string, LessonBlock[]>;
  /** Books only: per-project milestone progress, linked local folder, test runs, and audits. */
  projectWorkspaces: Record<string, ProjectWorkspaceState>;
}

const STORAGE_PREFIX = "atelier.course.runtime.v1.";
const IDB_NAME = "atelier-learn-runtime";
const IDB_STORE = "courseState";
const IDB_VERSION = 1;

export function createEmptyLearnerProfile(): LearnerProfile {
  return { masteredConcepts: [], misconceptions: [], explanationDepth: "balanced" };
}

export function createEmptyMilestoneProgress(): ProjectMilestoneProgress {
  return {
    completed: false,
    checkedAcceptanceIndices: [],
    checkedRubricIndices: [],
    notes: "",
  };
}

export function createEmptyProjectWorkspaceState(): ProjectWorkspaceState {
  return {
    notes: "",
    milestoneResults: {},
  };
}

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
    teachBackDrafts: {},
    workedExampleSteps: {},
    exerciseSets: {},
    designDrills: {},
    lessonNotes: {},
    capstone: {
      checkedRubricIndices: [],
      notes: "",
    },
    spacedReviews: {},
    chapterCalibration: {},
    learnerProfile: createEmptyLearnerProfile(),
    savedBonusBlocks: {},
    projectWorkspaces: {},
  };
}

function normalizeCalibration(raw: unknown): CalibrationProgress {
  const record = (raw ?? {}) as Partial<CalibrationProgress>;
  return {
    completed: record.completed === true,
    skipped: record.skipped === true,
    answers: { ...(record.answers ?? {}) },
  };
}

function stringList(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === "string")
    : [];
}

function normalizeLearnerProfile(raw: unknown): LearnerProfile {
  const record = (raw ?? {}) as Partial<LearnerProfile>;
  const depth = record.explanationDepth;
  return {
    masteredConcepts: stringList(record.masteredConcepts),
    misconceptions: stringList(record.misconceptions),
    explanationDepth:
      depth === "concise" || depth === "in-depth" ? depth : "balanced",
  };
}

function isAllowlistedRunner(raw: unknown): raw is AllowlistedTestRunner {
  return (
    raw === "pytest" ||
    raw === "vitest" ||
    raw === "cargo-test" ||
    raw === "go-test" ||
    raw === "npm-test"
  );
}

function numberIndexList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<number>();
  for (const item of raw) {
    if (typeof item === "number" && Number.isInteger(item) && item >= 0) {
      unique.add(item);
    }
  }
  return [...unique].sort((a, b) => a - b);
}

function normalizeProjectWorkspaces(
  raw: unknown,
): Record<string, ProjectWorkspaceState> {
  const out: Record<string, ProjectWorkspaceState> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [projectId, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Partial<ProjectWorkspaceState>;
    const milestoneResults: Record<string, ProjectMilestoneProgress> = {};
    if (record.milestoneResults && typeof record.milestoneResults === "object") {
      for (const [milestoneId, rawMilestone] of Object.entries(
        record.milestoneResults,
      )) {
        if (!rawMilestone || typeof rawMilestone !== "object") continue;
        const m = rawMilestone as Partial<ProjectMilestoneProgress>;
        const lastTestRun =
          m.lastTestRun &&
          typeof m.lastTestRun === "object" &&
          isAllowlistedRunner(m.lastTestRun.runner)
            ? {
                runner: m.lastTestRun.runner,
                commandLabel: String(m.lastTestRun.commandLabel ?? ""),
                passed: Boolean(m.lastTestRun.passed),
                exitCode:
                  typeof m.lastTestRun.exitCode === "number"
                    ? m.lastTestRun.exitCode
                    : null,
                output: String(m.lastTestRun.output ?? ""),
                durationMs:
                  typeof m.lastTestRun.durationMs === "number" &&
                  Number.isFinite(m.lastTestRun.durationMs)
                    ? m.lastTestRun.durationMs
                    : 0,
                ranAt: String(m.lastTestRun.ranAt ?? ""),
              }
            : undefined;
        const lastAudit =
          m.lastAudit && typeof m.lastAudit === "object"
            ? {
                summary: String(m.lastAudit.summary ?? ""),
                verdict:
                  m.lastAudit.verdict === "ready" ||
                  m.lastAudit.verdict === "needs-work" ||
                  m.lastAudit.verdict === "incomplete"
                    ? m.lastAudit.verdict
                    : ("needs-work" as const),
                findings: Array.isArray(m.lastAudit.findings)
                  ? m.lastAudit.findings
                      .filter(
                        (f): f is ProjectAuditFinding =>
                          Boolean(f && typeof f === "object"),
                      )
                      .map((f) => ({
                        category:
                          f.category === "rubric" ||
                          f.category === "complexity" ||
                          f.category === "edge-case" ||
                          f.category === "correctness"
                            ? f.category
                            : "rubric",
                        severity:
                          f.severity === "pass" ||
                          f.severity === "warn" ||
                          f.severity === "fail"
                            ? f.severity
                            : "warn",
                        title: String(f.title ?? ""),
                        detail: String(f.detail ?? ""),
                      }))
                  : [],
                rubricCoverage: Array.isArray(m.lastAudit.rubricCoverage)
                  ? m.lastAudit.rubricCoverage
                      .filter(
                        (r): r is { criterion: string; met: boolean; note: string } =>
                          Boolean(r && typeof r === "object"),
                      )
                      .map((r) => ({
                        criterion: String(r.criterion ?? ""),
                        met: Boolean(r.met),
                        note: String(r.note ?? ""),
                      }))
                  : [],
                providerLabel: String(m.lastAudit.providerLabel ?? ""),
                diffStat: String(m.lastAudit.diffStat ?? ""),
                auditedAt: String(m.lastAudit.auditedAt ?? ""),
              }
            : undefined;

        milestoneResults[milestoneId] = {
          appliedLessonId: typeof m.appliedLessonId === "string" ? m.appliedLessonId : undefined,
          completed: m.completed === true,
          checkedAcceptanceIndices: numberIndexList(m.checkedAcceptanceIndices),
          checkedRubricIndices: numberIndexList(m.checkedRubricIndices),
          notes: typeof m.notes === "string" ? m.notes : "",
          lastTestRun,
          lastAudit,
        };
      }
    }

    out[projectId] = {
      localPath:
        typeof record.localPath === "string" && record.localPath.trim().length > 0
          ? record.localPath.trim()
          : undefined,
      preferredRunner: isAllowlistedRunner(record.preferredRunner)
        ? record.preferredRunner
        : undefined,
      scaffoldTemplate: isAllowlistedRunner(record.scaffoldTemplate)
        ? record.scaffoldTemplate
        : undefined,
      activeMilestoneId:
        typeof record.activeMilestoneId === "string" &&
        record.activeMilestoneId.trim().length > 0
          ? record.activeMilestoneId.trim()
          : undefined,
      notes: typeof record.notes === "string" ? record.notes : "",
      milestoneResults,
    };
  }
  return out;
}

/** Backups are user-editable files, so drop any saved block the player cannot render. */
function normalizeBonusBlocks(raw: unknown): Record<string, LessonBlock[]> {
  const out: Record<string, LessonBlock[]> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, blocks] of Object.entries(raw)) {
    if (!Array.isArray(blocks)) continue;
    const valid = blocks.flatMap((block) => {
      const parsed = LessonBlockSchema.safeParse(block);
      return parsed.success ? [parsed.data] : [];
    });
    if (valid.length > 0) out[key] = valid;
  }
  return out;
}

function storageKey(slug: string): string {
  return `${STORAGE_PREFIX}${slug}`;
}

function validSnapshot(value: ExperimentSnapshot | undefined): value is ExperimentSnapshot {
  return Boolean(value && value.params && typeof value.params === "object" &&
    Object.values(value.params).every(Number.isFinite) &&
    value.readouts && typeof value.readouts === "object" &&
    Object.values(value.readouts).every((item) => typeof item === "string"));
}

function validPrediction(value: ExperimentPrediction | undefined): value is ExperimentPrediction {
  return Boolean(value && typeof value.metric === "string" && typeof value.expectChange === "boolean" &&
    validSnapshot(value.baseline) && Object.hasOwn(value.baseline.readouts, value.metric));
}

function normalizeLessonNotes(notes: PersistedCourseState["lessonNotes"] = {}): PersistedCourseState["lessonNotes"] {
  return Object.fromEntries(Object.entries(notes ?? {}).map(([key, entry]) => [key, {
    confidence: entry?.confidence === "low" || entry?.confidence === "medium" || entry?.confidence === "high"
      ? entry.confidence : undefined,
    practiceFocus: entry?.practiceFocus === "reinforce" || entry?.practiceFocus === "stretch"
      ? entry.practiceFocus : undefined,
    dismissedTips: entry?.dismissedTips ? stringList(entry.dismissedTips) : undefined,
    failureStreak: Number.isSafeInteger(entry?.failureStreak) && (entry?.failureStreak ?? 0) > 0
      ? entry.failureStreak : undefined,
    step: typeof entry?.step === "string" ? entry.step : undefined,
    reflection: typeof entry?.reflection === "string" ? entry.reflection : undefined,
    prediction: validPrediction(entry?.prediction) ? entry.prediction : undefined,
    comparisons: Array.isArray(entry?.comparisons) ? entry.comparisons.filter((item) =>
      validPrediction(item) && validSnapshot(item.result) && typeof item.note === "string",
    ) : [],
  }]));
}

export function normalizeCourseState(
  slug: string,
  raw: unknown,
): PersistedCourseState {
  const base = createEmptyCourseState(slug);
  if (!raw || typeof raw !== "object") return base;
  // `feynmanDrafts` is the pre-rename name, still present in saved progress and backups.
  const { feynmanDrafts, ...record } = raw as Partial<PersistedCourseState> & {
    feynmanDrafts?: PersistedCourseState["teachBackDrafts"];
  };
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
    teachBackDrafts: { ...(feynmanDrafts ?? {}), ...(record.teachBackDrafts ?? {}) },
    workedExampleSteps: { ...(record.workedExampleSteps ?? {}) },
    exerciseSets: { ...(record.exerciseSets ?? {}) },
    designDrills: { ...(record.designDrills ?? {}) },
    lessonNotes: normalizeLessonNotes(record.lessonNotes),
    capstone: {
      ...base.capstone,
      ...(record.capstone ?? {}),
      checkedRubricIndices: Array.isArray(record.capstone?.checkedRubricIndices)
        ? record.capstone.checkedRubricIndices
        : [],
    },
    spacedReviews: { ...(record.spacedReviews ?? {}) },
    chapterCalibration: Object.fromEntries(
      Object.entries(record.chapterCalibration ?? {}).map(([id, value]) => [
        id,
        normalizeCalibration(value),
      ]),
    ),
    learnerProfile: normalizeLearnerProfile(record.learnerProfile),
    savedBonusBlocks: normalizeBonusBlocks(record.savedBonusBlocks),
    projectWorkspaces: normalizeProjectWorkspaces(record.projectWorkspaces),
  };
}

export function loadCourseStateSync(slug: string): PersistedCourseState {
  if (typeof window === "undefined") return createEmptyCourseState(slug);
  try {
    const raw = window.localStorage.getItem(scopedKey(storageKey(slug)));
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
      const request = window.indexedDB.open(scopedKey(IDB_NAME), IDB_VERSION);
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
    window.localStorage.setItem(scopedKey(storageKey(state.slug)), JSON.stringify(stamped));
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
