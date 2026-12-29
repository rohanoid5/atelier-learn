import {
  CourseRequestSchema,
  MAX_BUDGET_DAYS,
  upgradeModeWeights,
  type CourseFormat,
  type CourseRequest,
  type DesignStudio,
} from "@atelier/schema";
import { normalizeWeights, sumWeights, type ModeWeights, DEFAULT_WEIGHTS, weightsEqual } from "./modes";
import { scopedKey } from "../platform/profileScope";
import { slugify } from "./slug";

export type Goal = CourseRequest["goal"];
export type PriorKnowledge = CourseRequest["priorKnowledge"];

export const GOAL_OPTIONS: ReadonlyArray<{ id: Goal; label: string; hint: string }> = [
  { id: "conceptual-fluency", label: "Conceptual fluency", hint: "Explain it clearly" },
  { id: "on-call-readiness", label: "On-call readiness", hint: "Debug it at 3 AM" },
  { id: "build-from-scratch", label: "Build from scratch", hint: "Ship a working version" },
  { id: "exam-mastery", label: "Exam mastery", hint: "Pass a formal assessment" },
];

export const PRIOR_OPTIONS: ReadonlyArray<{ id: PriorKnowledge; label: string }> = [
  { id: "novice", label: "Novice" },
  { id: "intermediate", label: "Intermediate" },
  { id: "senior-adjacent", label: "Senior-adjacent" },
];

export const BUDGET_LIMITS = {
  days: { min: 1, max: MAX_BUDGET_DAYS.sprint },
  bookDays: { min: 7, max: MAX_BUDGET_DAYS.book },
  minutesPerDay: { min: 15, max: 360 },
} as const;

export const DEFAULT_LOCAL_PATH = "./local-sources";

export interface IntakeDraft {
  format: CourseFormat;
  topic: string;
  slug: string;
  slugEdited: boolean;
  goal: Goal;
  priorKnowledge: PriorKnowledge;
  days: number;
  minutesPerDay: number;
  weights: ModeWeights;
  weightsEdited?: boolean;
  useWebSearch: boolean;
  useContext7: boolean;
  confluenceSpaces: string[];
  jiraProjects: string[];
  slackChannels: string[];
  githubRepos: string[];
  localPaths: string[];
  preferredStudio: DesignStudio;
  studioTouched: boolean;
  allowDynamicStudioSwitch: boolean;
}

export const EMPTY_DRAFT: IntakeDraft = {
  format: "sprint",
  topic: "",
  slug: "",
  slugEdited: false,
  goal: "conceptual-fluency",
  priorKnowledge: "intermediate",
  days: 5,
  minutesPerDay: 45,
  weights: DEFAULT_WEIGHTS,
  useWebSearch: true,
  useContext7: true,
  confluenceSpaces: [],
  jiraProjects: [],
  slackChannels: [],
  githubRepos: [],
  localPaths: [],
  preferredStudio: "editorial",
  studioTouched: false,
  allowDynamicStudioSwitch: true,
};

export function withTopic(draft: IntakeDraft, topic: string): IntakeDraft {
  return draft.slugEdited ? { ...draft, topic } : { ...draft, topic, slug: slugify(topic) };
}

const DEFAULT_DAYS: Record<CourseFormat, number> = { sprint: 5, book: 28 };

/** Switches format, resetting the day budget when it falls outside the new format's range. */
export function withFormat(draft: IntakeDraft, format: CourseFormat): IntakeDraft {
  if (draft.format === format) return draft;
  const limits = format === "book" ? BUDGET_LIMITS.bookDays : BUDGET_LIMITS.days;
  const inRange =
    draft.days >= limits.min &&
    draft.days <= limits.max &&
    draft.days !== DEFAULT_DAYS[draft.format];
  return { ...draft, format, days: inRange ? draft.days : DEFAULT_DAYS[format] };
}

export function formatStudyTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, "0")}m`;
}

export function buildCourseRequest(draft: IntakeDraft): CourseRequest {
  return {
    slug: draft.slug,
    format: draft.format,
    topic: draft.topic.trim(),
    goal: draft.goal,
    timeBudget: { days: draft.days, minutesPerDay: draft.minutesPerDay },
    priorKnowledge: draft.priorKnowledge,
    modeWeights:
      sumWeights(draft.weights) === 100 ? { ...draft.weights } : normalizeWeights(draft.weights),
    sources: {
      useWebSearch: draft.useWebSearch,
      useContext7: draft.useContext7,
      confluenceSpaces: draft.confluenceSpaces,
      jiraProjects: draft.jiraProjects,
      slackChannels: draft.slackChannels,
      githubRepos: draft.githubRepos,
      localPaths: draft.localPaths,
    },
    preferredStudio: draft.preferredStudio,
    allowDynamicStudioSwitch: draft.allowDynamicStudioSwitch,
  };
}

export function draftFromCourseRequest(req: CourseRequest): IntakeDraft {
  return {
    format: req.format ?? "sprint",
    topic: req.topic,
    slug: req.slug,
    slugEdited: true,
    weightsEdited: true,
    goal: req.goal,
    priorKnowledge: req.priorKnowledge,
    days: req.timeBudget.days,
    minutesPerDay: req.timeBudget.minutesPerDay,
    weights: {
      "real-world-practice": req.modeWeights["real-world-practice"] ?? 0,
      "active-recall": req.modeWeights["active-recall"] ?? 0,
      "deliberate-practice": req.modeWeights["deliberate-practice"] ?? 0,
      explorable: req.modeWeights.explorable ?? 0,
      "teach-back": req.modeWeights["teach-back"] ?? 0,
      "skip-what-you-know": req.modeWeights["skip-what-you-know"] ?? 0,
    },
    useWebSearch: req.sources.useWebSearch,
    useContext7: req.sources.useContext7,
    confluenceSpaces: [...req.sources.confluenceSpaces],
    jiraProjects: [...req.sources.jiraProjects],
    slackChannels: [...req.sources.slackChannels],
    githubRepos: [...req.sources.githubRepos],
    localPaths: [...req.sources.localPaths],
    preferredStudio: req.preferredStudio,
    studioTouched: true,
    allowDynamicStudioSwitch: req.allowDynamicStudioSwitch,
  };
}

export interface RequestValidation {
  ok: boolean;
  request?: CourseRequest;
  issues: Array<{ path: string; message: string }>;
}

/** Schema validation plus the modeWeights=100 rule enforced by scripts/validate-courses.ts. */
export function validateCourseRequest(raw: unknown): RequestValidation {
  const parsed = CourseRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join(".") || "(root)",
        message: i.message,
      })),
    };
  }
  const total = sumWeights(parsed.data.modeWeights);
  if (total !== 100) {
    return {
      ok: false,
      issues: [{ path: "modeWeights", message: `must sum to 100 (got ${total})` }],
    };
  }
  return { ok: true, request: parsed.data, issues: [] };
}

export function compileCommandFor(slug: string): string {
  return `@curriculum-compiler Compile courses/${slug}/request.json`;
}

export function blueprintCommandFor(slug: string): string {
  return `@curriculum-compiler Draft the book syllabus courses/${slug}/book.json from courses/${slug}/request.json`;
}

export function chapterCommandFor(slug: string, chapterId: string): string {
  return `@curriculum-compiler Compile chapter ${chapterId} of courses/${slug}/book.json`;
}

const DRAFT_STORAGE_KEY = "atelier.intakeDraft";

export function loadDraft(): IntakeDraft {
  try {
    const raw = window.localStorage.getItem(scopedKey(DRAFT_STORAGE_KEY));
    if (!raw) return EMPTY_DRAFT;
    const parsed = JSON.parse(raw) as Partial<IntakeDraft>;
    const weights = { ...EMPTY_DRAFT.weights, ...upgradeModeWeights(parsed.weights) };
    return {
      ...EMPTY_DRAFT,
      ...parsed,
      weights,
      weightsEdited: parsed.weightsEdited ?? !weightsEqual(weights, DEFAULT_WEIGHTS),
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function saveDraft(draft: IntakeDraft): boolean {
  try {
    window.localStorage.setItem(scopedKey(DRAFT_STORAGE_KEY), JSON.stringify(draft));
    return true;
  } catch (error) {
    console.warn("Could not save course draft", error);
    return false;
  }
}

export function clearDraft(): void {
  try {
    window.localStorage.removeItem(scopedKey(DRAFT_STORAGE_KEY));
  } catch {
    // Storage unavailable
  }
}
