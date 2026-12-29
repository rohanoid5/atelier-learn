import { LearningModeId, type CourseRequest, type LearningMode } from "@atelier/schema";

export type ModeWeights = Record<LearningMode, number>;

export const MODE_IDS: readonly LearningMode[] = LearningModeId.options;

export interface ModeMeta {
  id: LearningMode;
  label: string;
  mechanic: string;
  emits: string;
}

// Mirrors .agents/skills/learning-modes/SKILL.md so the mixer explains what each weight buys.
export const MODE_META: Record<LearningMode, ModeMeta> = {
  "real-world-practice": {
    id: "real-world-practice",
    label: "Real-World Practice",
    mechanic: "Real table names, payloads and CLI flags instead of foo/bar.",
    emits: "Direct-transfer widgets",
  },
  "active-recall": {
    id: "active-recall",
    label: "Active Recall",
    mechanic: "Pre-test gates before each explanation; interleaved checks from Day 2.",
    emits: "Retrieval gates",
  },
  "deliberate-practice": {
    id: "deliberate-practice",
    label: "Deliberate Practice",
    mechanic: "Fault sandboxes seeded with subtle bugs and a symptom → invariant → fix hint ladder.",
    emits: "Fault sandboxes",
  },
  explorable: {
    id: "explorable",
    label: "Explorable",
    mechanic: "Short prose coupled to scrubbable numbers that drive a live simulation.",
    emits: "Scrubbable simulations",
  },
  "teach-back": {
    id: "teach-back",
    label: "Teach-Back",
    mechanic: "A skeptical teammate probes undocumented edge cases at synthesis milestones.",
    emits: "Teach-back challenges",
  },
  "skip-what-you-know": {
    id: "skip-what-you-know",
    label: "Skip What You Know",
    mechanic: "Calibration questions let experienced learners skip foundational nodes.",
    emits: "Mastery calibration",
  },
};

export interface ModePreset {
  id: string;
  label: string;
  blurb: string;
  weights: ModeWeights;
}

export const MODE_PRESETS: readonly ModePreset[] = [
  {
    id: "on-call",
    label: "On-Call Incident Ready",
    blurb: "Break things on purpose, then recall the fix under pressure.",
    weights: {
      "deliberate-practice": 35,
      "active-recall": 20,
      "real-world-practice": 20,
      "teach-back": 15,
      explorable: 5,
      "skip-what-you-know": 5,
    },
  },
  {
    id: "visual-deep-dive",
    label: "First-Principles Visual Deep Dive",
    blurb: "Scrub every variable until the model feels obvious.",
    weights: {
      explorable: 40,
      "teach-back": 20,
      "active-recall": 15,
      "skip-what-you-know": 10,
      "real-world-practice": 10,
      "deliberate-practice": 5,
    },
  },
  {
    id: "senior-onboarding",
    label: "Fast Senior Onboarding",
    blurb: "Skip what you know, drill the house-specific details.",
    weights: {
      "skip-what-you-know": 30,
      "real-world-practice": 30,
      "active-recall": 15,
      "deliberate-practice": 15,
      explorable: 5,
      "teach-back": 5,
    },
  },
  {
    id: "math-stats",
    label: "Math & Stats Intuition",
    blurb: "Build intuition by moving parameters and predicting outcomes.",
    weights: {
      explorable: 35,
      "active-recall": 25,
      "deliberate-practice": 15,
      "skip-what-you-know": 10,
      "teach-back": 10,
      "real-world-practice": 5,
    },
  },
];

export const DEFAULT_WEIGHTS: ModeWeights = { ...MODE_PRESETS[1]!.weights };

export function recommendedWeights(goal: CourseRequest["goal"]): ModeWeights {
  switch (goal) {
    case "conceptual-fluency":
      return { ...DEFAULT_WEIGHTS };
    case "on-call-readiness":
      return { ...MODE_PRESETS.find((preset) => preset.id === "on-call")!.weights };
    case "build-from-scratch":
      return setModeWeight(DEFAULT_WEIGHTS, "real-world-practice", 45);
    case "exam-mastery":
      return setModeWeight(DEFAULT_WEIGHTS, "active-recall", 50);
  }
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

export function sumWeights(weights: Partial<ModeWeights>): number {
  return MODE_IDS.reduce((acc, id) => acc + (weights[id] ?? 0), 0);
}

/** Distribute `total` across `ids` proportionally to `basis` as integers (largest remainder). */
function apportion(
  ids: readonly LearningMode[],
  basis: Partial<ModeWeights>,
  total: number,
): Partial<ModeWeights> {
  const out: Partial<ModeWeights> = {};
  if (ids.length === 0) return out;
  const basisSum = ids.reduce((acc, id) => acc + clampPct(basis[id] ?? 0), 0);
  const raw = ids.map((id) => ({
    id,
    exact:
      basisSum > 0 ? (clampPct(basis[id] ?? 0) / basisSum) * total : total / ids.length,
  }));
  let assigned = 0;
  for (const r of raw) {
    const floor = Math.floor(r.exact);
    out[r.id] = floor;
    assigned += floor;
  }
  const byRemainder = [...raw].sort(
    (a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)),
  );
  for (let i = 0; i < total - assigned; i += 1) {
    const target = byRemainder[i % byRemainder.length]!;
    out[target.id] = (out[target.id] ?? 0) + 1;
  }
  return out;
}

/** Scale arbitrary weights to integers summing to exactly 100. All-zero input becomes an even split. */
export function normalizeWeights(weights: Partial<ModeWeights>): ModeWeights {
  return apportion(MODE_IDS, weights, 100) as ModeWeights;
}

/**
 * Pin one mode to `value` and redistribute the remainder across the other modes in
 * proportion to their current weights, so the mix always totals 100.
 */
export function setModeWeight(
  weights: ModeWeights,
  id: LearningMode,
  value: number,
): ModeWeights {
  const pinned = Math.round(clampPct(value));
  const others = MODE_IDS.filter((m) => m !== id);
  const rest = apportion(others, weights, 100 - pinned);
  return { ...(rest as ModeWeights), [id]: pinned };
}

export function weightsEqual(a: ModeWeights, b: ModeWeights): boolean {
  return MODE_IDS.every((id) => a[id] === b[id]);
}

export function matchPreset(weights: ModeWeights): ModePreset | undefined {
  return MODE_PRESETS.find((p) => weightsEqual(p.weights, weights));
}

export function rankModes(weights: ModeWeights): LearningMode[] {
  return [...MODE_IDS].sort((a, b) => weights[b] - weights[a]);
}
