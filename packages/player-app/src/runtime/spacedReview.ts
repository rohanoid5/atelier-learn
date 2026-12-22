import type { CourseManifest } from "@atelier/schema";

export const REVIEW_INTERVALS_DAYS = [3, 7, 21] as const;

export type ReviewOutcome = "pass" | "reinforce";

export interface SpacedReviewHistoryEntry {
  at: string;
  outcome: ReviewOutcome;
  intervalDays: number;
}

export interface SpacedReviewItem {
  nodeId: string;
  /** 0 -> 3d, 1 -> 7d, 2 -> 21d, 3 -> graduated */
  stage: 0 | 1 | 2 | 3;
  intervalDays: 3 | 7 | 21 | null;
  scheduledAt: string;
  nextReviewAt: string | null;
  lastReviewedAt: string | null;
  history: SpacedReviewHistoryEntry[];
}

export type ActiveRecallChallenge =
  | {
      kind: "choice";
      sourceLabel: string;
      prompt: string;
      options: Array<{
        id: string;
        label: string;
        diagnosticFeedback: string;
      }>;
      correctOptionId: string;
    }
  | {
      kind: "rubric";
      sourceLabel: string;
      prompt: string;
      checkpoints: string[];
    };

export interface CrossCourseReviewEntry {
  slug: string;
  courseTitle: string;
  nodeId: string;
  nodeTitle: string;
  item: SpacedReviewItem;
  due: boolean;
}

export function extractRecallChallenge(
  manifest: CourseManifest,
  nodeId: string,
): ActiveRecallChallenge | null {
  const node = manifest.nodes.find((n) => n.id === nodeId);
  if (!node) return null;

  const interleaved = node.blocks.find(
    (b) => b.kind === "retrieval-gate" && b.timing === "interleaved-check",
  );
  if (interleaved && interleaved.kind === "retrieval-gate") {
    return {
      kind: "choice",
      sourceLabel: "Interleaved Retrieval Check",
      prompt: interleaved.prompt,
      options: interleaved.options,
      correctOptionId: interleaved.correctOptionId,
    };
  }

  const preTest = node.blocks.find((b) => b.kind === "retrieval-gate");
  if (preTest && preTest.kind === "retrieval-gate") {
    return {
      kind: "choice",
      sourceLabel: "Active Recall Check",
      prompt: preTest.prompt,
      options: preTest.options,
      correctOptionId: preTest.correctOptionId,
    };
  }

  const calibration = manifest.calibrationQuestions.find(
    (q) => q.unlocksNodeId === nodeId,
  );
  if (calibration) {
    return {
      kind: "choice",
      sourceLabel: "Calibration Recall Check",
      prompt: calibration.question,
      options: calibration.options.map((label, idx) => ({
        id: `cal-opt-${idx}`,
        label,
        diagnosticFeedback:
          idx === calibration.correctIndex
            ? "Correct — foundational invariant recalled accurately."
            : "Review the foundational invariant in this node and reinforce in 3 days.",
      })),
      correctOptionId: `cal-opt-${calibration.correctIndex}`,
    };
  }

  const feynman = node.blocks.find((b) => b.kind === "feynman-challenger");
  if (feynman && feynman.kind === "feynman-challenger") {
    return {
      kind: "rubric",
      sourceLabel: `Teach-Back Recall · ${feynman.persona}`,
      prompt: feynman.openingChallenge,
      checkpoints: feynman.rubricKeyPoints,
    };
  }

  const sandbox = node.blocks.find((b) => b.kind === "fault-sandbox");
  if (sandbox && sandbox.kind === "fault-sandbox") {
    return {
      kind: "rubric",
      sourceLabel: "Fault Invariant Recall",
      prompt: `${sandbox.scenarioTitle} — Explain the failure mode and fix from memory.`,
      checkpoints: [sandbox.assertionsDescription, ...sandbox.hintLadder],
    };
  }

  return null;
}

export function sortCrossCourseReviews(
  entries: CrossCourseReviewEntry[],
  nowMs: number = Date.now(),
): CrossCourseReviewEntry[] {
  return [...entries].sort((a, b) => {
    const aDue = isReviewDue(a.item, nowMs) ? 0 : 1;
    const bDue = isReviewDue(b.item, nowMs) ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    return (a.item.nextReviewAt ?? "").localeCompare(b.item.nextReviewAt ?? "");
  });
}

const MS_PER_DAY = 86_400_000;

function addDaysIso(baseIso: string, days: number): string {
  const baseMs = Date.parse(baseIso);
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBase + days * MS_PER_DAY).toISOString();
}

export function scheduleNodeReview(
  nodeId: string,
  nowIso: string = new Date().toISOString(),
): SpacedReviewItem {
  const interval = REVIEW_INTERVALS_DAYS[0];
  return {
    nodeId,
    stage: 0,
    intervalDays: interval,
    scheduledAt: nowIso,
    nextReviewAt: addDaysIso(nowIso, interval),
    lastReviewedAt: null,
    history: [],
  };
}

export function completeNodeReview(
  item: SpacedReviewItem,
  outcome: ReviewOutcome,
  nowIso: string = new Date().toISOString(),
): SpacedReviewItem {
  const recordedInterval = item.intervalDays ?? REVIEW_INTERVALS_DAYS[0];
  const nextHistory: SpacedReviewHistoryEntry[] = [
    ...item.history,
    { at: nowIso, outcome, intervalDays: recordedInterval },
  ];

  if (outcome === "reinforce") {
    const interval = REVIEW_INTERVALS_DAYS[0];
    return {
      ...item,
      stage: 0,
      intervalDays: interval,
      nextReviewAt: addDaysIso(nowIso, interval),
      lastReviewedAt: nowIso,
      history: nextHistory,
    };
  }

  const nextStage = Math.min(3, item.stage + 1) as 0 | 1 | 2 | 3;
  if (nextStage === 3) {
    return {
      ...item,
      stage: 3,
      intervalDays: null,
      nextReviewAt: null,
      lastReviewedAt: nowIso,
      history: nextHistory,
    };
  }

  const nextInterval = REVIEW_INTERVALS_DAYS[nextStage];
  return {
    ...item,
    stage: nextStage,
    intervalDays: nextInterval,
    nextReviewAt: addDaysIso(nowIso, nextInterval),
    lastReviewedAt: nowIso,
    history: nextHistory,
  };
}

export function isReviewDue(
  item: SpacedReviewItem,
  nowMs: number = Date.now(),
): boolean {
  if (!item.nextReviewAt) return false;
  const dueMs = Date.parse(item.nextReviewAt);
  return Number.isFinite(dueMs) && dueMs <= nowMs;
}

export function formatReviewCountdown(
  item: SpacedReviewItem,
  nowMs: number = Date.now(),
): string {
  if (item.stage === 3 || !item.nextReviewAt) return "Graduated";
  const dueMs = Date.parse(item.nextReviewAt);
  if (!Number.isFinite(dueMs)) return `${item.intervalDays ?? 3}d`;
  const diffMs = dueMs - nowMs;
  if (diffMs <= 0) return "Due now";
  const diffDays = Math.ceil(diffMs / MS_PER_DAY);
  return `In ${diffDays}d (${item.intervalDays}d cycle)`;
}

export function sortReviewQueue(
  items: SpacedReviewItem[],
  nowMs: number = Date.now(),
): SpacedReviewItem[] {
  return [...items].sort((a, b) => {
    const aGrad = a.stage === 3 ? 1 : 0;
    const bGrad = b.stage === 3 ? 1 : 0;
    if (aGrad !== bGrad) return aGrad - bGrad;
    const aDue = isReviewDue(a, nowMs) ? 0 : 1;
    const bDue = isReviewDue(b, nowMs) ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    return (a.nextReviewAt ?? "").localeCompare(b.nextReviewAt ?? "");
  });
}
