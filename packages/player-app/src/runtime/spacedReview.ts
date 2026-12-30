import type { CourseManifest, LessonBlock } from "@atelier/schema";

export const REVIEW_INTERVALS_DAYS = [3, 7, 21] as const;

export type ReviewOutcome = "pass" | "reinforce";

export interface SpacedReviewHistoryEntry {
  verified?: boolean;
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

function extractChallengeFromBlocks(
  blocks: LessonBlock[],
  labelPrefix: string,
): ActiveRecallChallenge | null {
  const interleaved = blocks.find(
    (b) => b.kind === "retrieval-gate" && b.timing === "interleaved-check",
  );
  if (interleaved && interleaved.kind === "retrieval-gate") {
    return {
      kind: "choice",
      sourceLabel: labelPrefix
        ? `${labelPrefix} · Interleaved Retrieval Check`
        : "Interleaved Retrieval Check",
      prompt: interleaved.prompt,
      options: interleaved.options,
      correctOptionId: interleaved.correctOptionId,
    };
  }

  const preTest = blocks.find((b) => b.kind === "retrieval-gate");
  if (preTest && preTest.kind === "retrieval-gate") {
    return {
      kind: "choice",
      sourceLabel: labelPrefix
        ? `${labelPrefix} · Active Recall Check`
        : "Active Recall Check",
      prompt: preTest.prompt,
      options: preTest.options,
      correctOptionId: preTest.correctOptionId,
    };
  }

  const teachBack = blocks.find((b) => b.kind === "teach-back-challenge");
  if (teachBack && teachBack.kind === "teach-back-challenge") {
    return {
      kind: "rubric",
      sourceLabel: labelPrefix
        ? `${labelPrefix} · Teach-Back Recall`
        : `Teach-Back Recall · ${teachBack.persona}`,
      prompt: teachBack.openingChallenge,
      checkpoints: teachBack.rubricKeyPoints,
    };
  }

  const sandbox = blocks.find((b) => b.kind === "fault-sandbox");
  if (sandbox && sandbox.kind === "fault-sandbox") {
    return {
      kind: "rubric",
      sourceLabel: labelPrefix
        ? `${labelPrefix} · Fault Invariant Recall`
        : "Fault Invariant Recall",
      prompt: `${sandbox.scenarioTitle} — Explain the failure mode and fix from memory.`,
      checkpoints: [sandbox.assertionsDescription, ...sandbox.hintLadder],
    };
  }

  const exerciseSet = blocks.find((b) => b.kind === "exercise-set");
  if (exerciseSet && exerciseSet.kind === "exercise-set") {
    const first = exerciseSet.exercises[0];
    if (first) {
      return {
        kind: "rubric",
        sourceLabel: labelPrefix
          ? `${labelPrefix} · Exercise Recall`
          : `Exercise Recall · ${exerciseSet.title}`,
        prompt: `${first.title ?? exerciseSet.title} — Outline the algorithm, boundary cases, and complexity from memory.`,
        checkpoints: [
          first.prompt,
          ...(first.complexityHint ? [first.complexityHint] : []),
          ...first.hintLadder,
        ],
      };
    }
  }

  const designDrill = blocks.find((b) => b.kind === "design-drill");
  if (designDrill && designDrill.kind === "design-drill") {
    const card = designDrill.decisionCards[0];
    if (card) {
      const recommended = card.options.find((o) => o.recommended) ?? card.options[0]!;
      return {
        kind: "choice",
        sourceLabel: labelPrefix
          ? `${labelPrefix} · Design Decision Recall`
          : `Design Decision Recall · ${designDrill.title}`,
        prompt: card.prompt,
        options: card.options.map((opt) => ({
          id: opt.id,
          label: opt.label,
          diagnosticFeedback: opt.recommended
            ? `Recommended — ${opt.rationale ?? opt.tradeOffs}`
            : `Trade-offs: ${opt.tradeOffs} · Failure modes: ${opt.failureModes}`,
        })),
        correctOptionId: recommended.id,
      };
    }
  }

  const worked = blocks.find((b) => b.kind === "worked-example");
  if (worked && worked.kind === "worked-example") {
    return {
      kind: "rubric",
      sourceLabel: labelPrefix
        ? `${labelPrefix} · Worked Trace Recall`
        : `Worked Trace Recall · ${worked.title}`,
      prompt: `${worked.title} — Walk through the key state transitions from memory.`,
      checkpoints: worked.steps.map((s) => `${s.title}: ${s.explanation}`),
    };
  }

  return null;
}

export function extractRecallChallenge(
  manifest: CourseManifest,
  nodeId: string,
  bonusBlocks: LessonBlock[] = [],
): ActiveRecallChallenge | null {
  if (bonusBlocks.length > 0) {
    const bonusChallenge = extractChallengeFromBlocks(bonusBlocks, "AI Practice");
    if (bonusChallenge) return bonusChallenge;
  }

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

  return extractChallengeFromBlocks(node.blocks, "");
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

export function canBringReviewForward(item: SpacedReviewItem | undefined, now = Date.now()) {
  return Boolean(item && item.stage < 3 && item.nextReviewAt &&
    Date.parse(item.nextReviewAt) > now + MS_PER_DAY);
}

export function bringReviewForward(item: SpacedReviewItem, now = Date.now()): SpacedReviewItem {
  return canBringReviewForward(item, now)
    ? { ...item, nextReviewAt: new Date(now + MS_PER_DAY).toISOString() }
    : item;
}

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
  checked = false,
): SpacedReviewItem {
  const recordedInterval = item.intervalDays ?? REVIEW_INTERVALS_DAYS[0];
  const nextHistory: SpacedReviewHistoryEntry[] = [
    ...item.history,
    {
      at: nowIso, outcome, intervalDays: recordedInterval,
      ...(checked && outcome === "pass" && isReviewDue(item, Date.parse(nowIso))
        ? { verified: true } : {}),
    },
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
