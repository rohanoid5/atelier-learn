import {
  LessonBlockSchema,
  type CourseManifest,
  type LessonBlock,
  type MilestoneProject,
  type WidgetParamSpec,
} from "@atelier/schema";
import type {
  MentorCodeBuffer,
  MentorLearnerProfile,
  MentorProjectContext,
  MentorStance,
  NodeTutorCitation,
  NodeTutorResponse,
} from "../../platform/provider";
import type { PersistedCourseState } from "../../runtime/persistence";
import { getFlag } from "../../flags";

export type { MentorStance };

export const MENTOR_STANCES: ReadonlyArray<{
  id: MentorStance;
  label: string;
  shortLabel: string;
  description: string;
  placeholder: string;
}> = [
  {
    id: "socratic",
    label: "Socratic Guide",
    shortLabel: "Socratic",
    description: "Asks guiding questions so you uncover the invariant yourself.",
    placeholder: "What step or invariant feels fuzzy right now?",
  },
  {
    id: "explain",
    label: "Explain / Analogize",
    shortLabel: "Explain",
    description: "Clear engineering intuition grounded in live params and sources.",
    placeholder: "Ask for a mental model, analogy, or citation check…",
  },
  {
    id: "review",
    label: "Review My Work",
    shortLabel: "Review",
    description: "Audits your live code buffer, failing tests, or milestone diff.",
    placeholder: "Ask why a test fails or how to tighten complexity…",
  },
  {
    id: "generate-exercise",
    label: "Generate Bonus Exercise",
    shortLabel: "Exercise",
    description: "Synthesizes a validated practice block you can save into the lesson.",
    placeholder: "Describe the edge case, drill type, or twist to practice…",
  },
];

export const ALLOWED_BONUS_BLOCK_KINDS = new Set<LessonBlock["kind"]>([
  "retrieval-gate",
  "fault-sandbox",
  "exercise-set",
  "worked-example",
  "design-drill",
  "teach-back-challenge",
]);

export function validateBonusExerciseBlock(
  raw: unknown,
): { ok: true; block: LessonBlock } | { ok: false; error: string } {
  const parsed = LessonBlockSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    return {
      ok: false,
      error: `Generated exercise failed LessonBlockSchema (${where}${issue?.message ?? "invalid shape"}).`,
    };
  }
  if (!ALLOWED_BONUS_BLOCK_KINDS.has(parsed.data.kind)) {
    return {
      ok: false,
      error: `Block kind "${parsed.data.kind}" cannot be saved as an interactive bonus exercise.`,
    };
  }
  return { ok: true, block: parsed.data };
}

const QUERY_STOP_WORDS = new Set([
  "what",
  "why",
  "how",
  "when",
  "where",
  "which",
  "does",
  "this",
  "that",
  "with",
  "from",
  "about",
  "into",
  "here",
  "node",
  "explain",
  "tell",
  "should",
  "would",
  "could",
  "have",
  "been",
  "being",
  "they",
  "them",
  "their",
  "there",
  "then",
  "than",
]);

function normalizeToken(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.length > 5 && lower.endsWith("ing")) return lower.slice(0, -3);
  if (lower.length > 4 && lower.endsWith("ed")) return lower.slice(0, -2);
  if (lower.length > 4 && lower.endsWith("es")) return lower.slice(0, -2);
  if (lower.length > 4 && lower.endsWith("s")) return lower.slice(0, -1);
  return lower;
}

function extractQueryTerms(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9_#-]+/)
        .filter((t) => t.length >= 3 && !QUERY_STOP_WORDS.has(t))
        .map(normalizeToken),
    ),
  ];
}

function cleanProseForDisplay(
  markdown: string,
  liveParams: Record<string, number>,
): string {
  return markdown
    .replace(/\{\{scrub:([a-zA-Z0-9_.-]+)\}\}/g, (_m, name: string) => {
      const val = liveParams[name];
      return val !== undefined ? `\`${name}=${val}\`` : `\`${name}\``;
    })
    .replace(/^#{1,4}\s+/gm, "")
    .trim();
}

export interface NodeTutorContext {
  localHint?: string;
  slug: string;
  nodeId: string;
  nodeTitle: string;
  proseParagraphs: string[];
  proseContext: string;
  liveParams: Record<string, number>;
  paramSpecs: Record<string, WidgetParamSpec>;
  citations: NodeTutorCitation[];
  codeBuffers: MentorCodeBuffer[];
  designNotes: string[];
  projectMilestone?: MentorProjectContext;
  learnerProfile: MentorLearnerProfile;
  nodeBlocks: LessonBlock[];
}

export interface BuildNodeTutorContextOptions {
  state?: PersistedCourseState;
  activeProject?: MilestoneProject | null;
}

function collectBlockCodeBuffers(
  nodeId: string,
  blocks: LessonBlock[],
  keyFor: (index: number) => string,
  state: PersistedCourseState | undefined,
  codeBuffers: MentorCodeBuffer[],
  designNotes: string[],
): void {
  blocks.forEach((block, idx) => {
    const key = keyFor(idx);
    if (block.kind === "fault-sandbox") {
      const draft = state?.sandboxDrafts[key];
      const code = draft?.code ?? block.brokenCode;
      const results = draft?.results ?? [];
      const failedAssertions = results
        .filter((r) => !r.passed)
        .map((r) => `${r.label}: ${r.message}`);
      const passedCount = results.filter((r) => r.passed).length;
      codeBuffers.push({
        label: block.scenarioTitle,
        runtime: block.runtime,
        code: code.slice(0, 4000),
        modified: code !== block.brokenCode,
        passedCount,
        totalCount: results.length || (block.assertions?.length ?? 0),
        failedAssertions,
      });
    } else if (block.kind === "exercise-set") {
      const setState = state?.exerciseSets[key];
      const activeEx =
        block.exercises.find((ex) => ex.id === setState?.activeExerciseId) ??
        block.exercises[0];
      if (!activeEx) return;
      const item = setState?.items[activeEx.id];
      const code = item?.code ?? activeEx.starterCode;
      const visible = item?.visibleResults ?? [];
      const hidden = item?.hiddenResults ?? [];
      const allResults = [...visible, ...hidden];
      const failedAssertions = [
        ...visible
          .filter((r) => !r.passed)
          .map((r) => `[visible] ${r.label}: ${r.message}`),
        ...hidden
          .filter((r) => !r.passed)
          .map((r) => `[hidden] ${r.label}: ${r.message}`),
      ];
      codeBuffers.push({
        label: `${block.title} — ${activeEx.title ?? activeEx.id} (${activeEx.difficulty})`,
        runtime: activeEx.runtime,
        code: code.slice(0, 4000),
        modified: code !== activeEx.starterCode,
        passedCount: allResults.filter((r) => r.passed).length,
        totalCount:
          allResults.length ||
          activeEx.visibleTests.length + activeEx.hiddenTests.length,
        failedAssertions,
      });
    } else if (block.kind === "design-drill") {
      const drill = state?.designDrills[key];
      if (!drill) return;
      for (const card of block.decisionCards) {
        const pickedId = drill.selectedOptions[card.id];
        if (!pickedId) continue;
        const opt = card.options.find((o) => o.id === pickedId);
        if (opt) {
          designNotes.push(
            `${card.prompt} → picked "${opt.label}" (${opt.recommended ? "recommended" : "non-recommended"}; trade-offs: ${opt.tradeOffs})`,
          );
        }
      }
    }
  });
}

export function buildNodeTutorContext(
  manifest: CourseManifest,
  nodeId: string,
  liveParams: Record<string, number>,
  paramSpecs: Record<string, WidgetParamSpec>,
  options: BuildNodeTutorContextOptions = {},
): NodeTutorContext {
  const { state, activeProject } = options;
  const node = manifest.nodes.find((n) => n.id === nodeId);
  const citationById = new Map(manifest.citations.map((c) => [c.id, c]));
  const nodeCitationIds = new Set<string>();
  const proseParagraphs: string[] = [];
  const codeBuffers: MentorCodeBuffer[] = [];
  const designNotes: string[] = [];

  if (node) {
    for (const block of node.blocks) {
      if (block.kind === "prose") {
        for (const cid of block.citationIds) nodeCitationIds.add(cid);
        const parts = block.markdown
          .split(/\n{2,}/)
          .map((p) => cleanProseForDisplay(p, liveParams))
          .filter((p) => p.length > 0);
        proseParagraphs.push(...parts);
      } else if (block.kind === "fault-sandbox") {
        proseParagraphs.push(
          `Sandbox invariant (${block.scenarioTitle}): ${block.assertionsDescription}`,
        );
      } else if (block.kind === "worked-example") {
        proseParagraphs.push(
          `Worked example (${block.title}): ${block.steps.map((s) => `${s.title} — ${s.explanation}`).join(" ")}`,
        );
      } else if (block.kind === "exercise-set") {
        proseParagraphs.push(
          `Exercise bank (${block.title}): ${block.exercises.map((ex) => `[${ex.difficulty}] ${ex.prompt}`).join(" ")}`,
        );
      } else if (block.kind === "design-drill") {
        proseParagraphs.push(
          `Design drill (${block.title}): ${block.scenario}`,
        );
      }
    }

    collectBlockCodeBuffers(
      nodeId,
      node.blocks,
      (idx) => `${nodeId}::${idx}`,
      state,
      codeBuffers,
      designNotes,
    );
  }

  const savedBonus = state?.savedBonusBlocks[nodeId] ?? [];
  if (savedBonus.length > 0) {
    collectBlockCodeBuffers(
      nodeId,
      savedBonus,
      (idx) => `${nodeId}::bonus::${idx}`,
      state,
      codeBuffers,
      designNotes,
    );
  }

  let projectMilestone: MentorProjectContext | undefined;
  if (activeProject) {
    const ws = state?.projectWorkspaces[activeProject.id];
    const milestone =
      activeProject.milestones.find((m) => m.id === ws?.activeMilestoneId) ??
      activeProject.milestones[0];
    if (milestone) {
      const mProg = ws?.milestoneResults[milestone.id];
      projectMilestone = {
        projectId: activeProject.id,
        projectTitle: activeProject.title,
        milestoneId: milestone.id,
        milestoneTitle: milestone.title,
        milestoneBrief: milestone.brief,
        acceptanceChecks: milestone.acceptanceChecks,
        rubric: milestone.rubric,
        lastTestPassed: mProg?.lastTestRun?.passed,
        lastTestOutput: mProg?.lastTestRun?.output?.slice(-1200),
        lastAuditSummary: mProg?.lastAudit?.summary,
      };
      proseParagraphs.unshift(
        `Project "${activeProject.title}" — Milestone "${milestone.title}": ${milestone.brief}`,
      );
    }
  }

  // Sort citations by authority: tribal-override -> authoritative -> superseded-by-newer
  const authorityRank = (status: string) =>
    status === "tribal-override"
      ? 0
      : status === "authoritative"
        ? 1
        : 2;

  const citations: NodeTutorCitation[] = [...nodeCitationIds]
    .map((id) => citationById.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .sort((a, b) => authorityRank(a.status) - authorityRank(b.status))
    .map((c) => ({
      id: c.id,
      sourceType: c.sourceType,
      title: c.title,
      timestamp: c.timestamp,
      status: c.status,
      conflictNote: c.conflictNote,
    }));

  const learnerProfile: MentorLearnerProfile = state?.learnerProfile ?? {
    masteredConcepts: [],
    misconceptions: [],
    explanationDepth: "balanced",
  };

  let localHint: string | undefined;
  if (getFlag("adaptive-mentor") === "on" && node && state && !activeProject) {
    for (const [index, block] of node.blocks.entries()) {
      const key = `${nodeId}::${index}`;
      if (block.kind === "fault-sandbox") {
        const draft = state.sandboxDrafts[key];
        if (draft?.results?.some((r) => !r.passed)) {
          localHint = block.hintLadder[Math.max(0, draft.revealedHints - 1)];
          break;
        }
      }
      if (block.kind === "exercise-set") {
        const set = state.exerciseSets[key];
        const exercise = block.exercises.find((item) => item.id === set?.activeExerciseId);
        const item = exercise && set?.items[exercise.id];
        if (item && [...(item.visibleResults ?? []), ...(item.hiddenResults ?? [])].some((r) => !r.passed)) {
          localHint = exercise.hintLadder[Math.max(0, item.revealedHints - 1)];
          break;
        }
      }
    }
  }

  return {
    slug: manifest.request.slug,
    localHint,
    nodeId,
    nodeTitle: activeProject
      ? `${activeProject.title}${projectMilestone ? ` · ${projectMilestone.milestoneTitle}` : ""}`
      : (node?.title ?? nodeId),
    proseParagraphs,
    proseContext: proseParagraphs.join("\n\n"),
    liveParams,
    paramSpecs,
    citations,
    codeBuffers,
    designNotes,
    projectMilestone,
    learnerProfile,
    nodeBlocks: [...(node?.blocks ?? []), ...savedBonus],
  };
}

function buildGroundedBonusBlock(
  context: NodeTutorContext,
  question: string,
): { block: LessonBlock; summary: string } {
  const qLower = question.toLowerCase();
  const overrides = context.citations.filter(
    (c) => c.status === "tribal-override",
  );
  const firstParam = Object.entries(context.liveParams)[0];
  const existingExerciseBlock = context.nodeBlocks.find(
    (b): b is Extract<LessonBlock, { kind: "exercise-set" }> =>
      b.kind === "exercise-set",
  );
  const existingSandbox = context.nodeBlocks.find(
    (b): b is Extract<LessonBlock, { kind: "fault-sandbox" }> =>
      b.kind === "fault-sandbox",
  );
  const existingDesign = context.nodeBlocks.find(
    (b): b is Extract<LessonBlock, { kind: "design-drill" }> =>
      b.kind === "design-drill",
  );

  const wantsWorkedExample = /\b(worked|step|trace|walkthrough|dry[- ]run|guided warmup)\b/i.test(
    qLower,
  );
  const wantsDesignDrill =
    /\b(design|capacity|estimat|architect|trade[- ]?off|latency|cost|scale)\b/i.test(
      qLower,
    );
  const wantsCodingDrill =
    /\b(variation|code|coding|exercise|sandbox|python|typescript|implement|edge case|function|drill|debug)\b/i.test(
      qLower,
    );

  if (wantsWorkedExample) {
    const paramSummary = firstParam
      ? `${firstParam[0]} = ${firstParam[1]}`
      : "baseline input";
    const block: LessonBlock = {
      kind: "worked-example",
      modeOrigin: "explorable",
      title: `Bonus Trace · ${context.nodeTitle}`,
      language:
        existingExerciseBlock?.exercises[0]?.runtime === "python-pyodide"
          ? "python"
          : "typescript",
      code:
        context.codeBuffers[0]?.code.trim() ||
        `// State trace for ${context.nodeTitle}\nfunction checkInvariant(value: number) {\n  if (value <= 0) return "reject";\n  return "accept";\n}`,
      steps: [
        {
          title: "1. Establish the invariant",
          explanation:
            context.proseParagraphs[0]?.slice(0, 220) ||
            `Identify the core invariant governing ${context.nodeTitle}.`,
          highlightLines: [1, 2],
          stateRows: [
            { checkpoint: "Input", state: paramSummary },
            {
              checkpoint: "Active Guard",
              state: overrides[0]?.title ?? "Primary lesson invariant",
            },
          ],
          callout: "Check boundary values before optimizing the hot path.",
        },
        {
          title: "2. Stress the boundary condition",
          explanation:
            "Evaluate the edge case (zero, empty input, or burst saturation) and confirm the state transition stays valid.",
          highlightLines: [3, 4],
          stateRows: [
            { checkpoint: "Boundary", state: "value <= 0 -> reject" },
            { checkpoint: "Steady State", state: "invariant preserved" },
          ],
        },
      ],
    };
    return {
      block,
      summary: `Generated a 2-step **Worked Example** trace anchored on \`${context.nodeTitle}\`. Preview the steps below and save it to the lesson if you want to keep it.`,
    };
  }

  if (wantsDesignDrill || (existingDesign && !wantsCodingDrill)) {
    const baseMetric = firstParam ? Math.max(1, Math.round(firstParam[1])) : 10;
    const block: LessonBlock = {
      kind: "design-drill",
      modeOrigin: "real-world-practice",
      title: `Bonus Design Drill · ${context.nodeTitle}`,
      scenario: `Stress-test "${context.nodeTitle}" under a 3x traffic spike (${question.trim().slice(0, 140)}). Balance headroom against tail latency and failure blast radius.`,
      estimator: {
        inputs: [
          {
            id: "baseLoad",
            label: "Baseline load",
            default: baseMetric,
            min: 1,
            max: Math.max(100, baseMetric * 10),
            step: 1,
            unit: "req/s",
          },
          {
            id: "spikeFactor",
            label: "Spike multiplier",
            default: 3,
            min: 1,
            max: 10,
            step: 1,
            unit: "×",
          },
        ],
        formulas: [
          {
            id: "peakLoad",
            label: "Peak demand",
            expression: "baseLoad * spikeFactor",
            unit: "req/s",
            precision: 0,
            minExpected: 1,
            maxExpected: Math.max(500, baseMetric * 50),
            note: "Provision above peak demand or apply backpressure before saturation.",
          },
        ],
      },
      decisionCards: [
        {
          id: "bonus-guardrail",
          prompt: `Under 3× peak load in ${context.nodeTitle}, which safeguard preserves the core invariant?`,
          options: [
            {
              id: "bounded-admission",
              label: "Bounded admission with explicit backpressure",
              tradeOffs: "Rejects excess load early with deterministic error codes.",
              failureModes: "Misconfigured thresholds can shed healthy traffic.",
              latencyImpact: "Keeps p99 latency bounded",
              costImpact: "Predictable compute ceiling",
              recommended: true,
              rationale:
                "Preserves system invariants instead of allowing unbounded queue growth.",
            },
            {
              id: "unbounded-retry",
              label: "Unbounded in-memory buffering + immediate retries",
              tradeOffs: "Hides transient drops momentarily but amplifies congestion.",
              failureModes: "Retry storms and OOM cascades under sustained spikes.",
              latencyImpact: "Unbounded tail latency",
              costImpact: "Memory & CPU spikes",
              recommended: false,
            },
          ],
        },
      ],
    };
    return {
      block,
      summary: `Generated a **Design Drill** with a live capacity estimator and architecture decision card for \`${context.nodeTitle}\`.`,
    };
  }

  if (wantsCodingDrill && (existingExerciseBlock || existingSandbox || /python|typescript|json|variation/i.test(qLower))) {
    const prefersPython =
      /python/i.test(qLower) ||
      existingExerciseBlock?.exercises[0]?.runtime === "python-pyodide" ||
      existingSandbox?.runtime === "python-pyodide";
    const prefersJson =
      /json|config/i.test(qLower) || existingSandbox?.runtime === "json-payload";

    if (prefersJson) {
      const block: LessonBlock = {
        kind: "fault-sandbox",
        modeOrigin: "deliberate-practice",
        runtime: "json-payload",
        scenarioTitle: `Bonus Config Hardening · ${context.nodeTitle}`,
        brokenCode: JSON.stringify(
          {
            service: context.nodeId,
            enforced: false,
            maxRetries: 99,
            timeoutMs: 0,
          },
          null,
          2,
        ),
        hintLadder: [
          "Enable `enforced: true` so the safety invariant cannot be bypassed.",
          "Bound `maxRetries` (<= 3) and set a positive `timeoutMs` (>= 100).",
        ],
        assertionsDescription:
          "Config must enforce the invariant (`enforced: true`), bound `maxRetries <= 3`, and set `timeoutMs >= 100`.",
        assertions: [
          {
            id: "bonus-enforced",
            kind: "json-field",
            label: "Invariant enforced",
            path: "enforced",
            op: "eq",
            expected: true,
          },
          {
            id: "bonus-retries",
            kind: "json-field",
            label: "Bounded retries (<= 3)",
            path: "maxRetries",
            op: "lte",
            expected: 3,
          },
          {
            id: "bonus-timeout",
            kind: "json-field",
            label: "Positive timeout (>= 100ms)",
            path: "timeoutMs",
            op: "gte",
            expected: 100,
          },
        ],
        referenceSolution: JSON.stringify(
          {
            service: context.nodeId,
            enforced: true,
            maxRetries: 3,
            timeoutMs: 250,
          },
          null,
          2,
        ),
      };
      return {
        block,
        summary: `Generated a **Fault Sandbox** config-hardening drill for \`${context.nodeTitle}\`. Run the assertions in the preview or save it into this lesson.`,
      };
    }

    if (prefersPython) {
      const block: LessonBlock = {
        kind: "exercise-set",
        modeOrigin: "deliberate-practice",
        title: `Bonus Python Variation · ${context.nodeTitle}`,
        exercises: [
          {
            id: `bonus-py-${Date.now().toString(36)}`,
            title: "Boundary Guard Variation",
            difficulty: "edge-case",
            runtime: "python-pyodide",
            prompt: `Implement \`clamp_budget(value, limit)\` for "${context.nodeTitle}": return \`0\` when \`value < 0\`, \`limit\` when \`value > limit\`, and \`value\` otherwise (raise no errors on \`limit == 0\`).`,
            starterCode:
              "def clamp_budget(value, limit):\n    # Fix boundary handling for negative values and zero limit\n    return value\n",
            visibleTests: [
              {
                id: "py-neg",
                kind: "py-eval",
                label: "Clamps negative input to 0",
                testCode: "assert clamp_budget(-5, 10) == 0",
              },
              {
                id: "py-hi",
                kind: "py-eval",
                label: "Clamps values above limit",
                testCode: "assert clamp_budget(18, 10) == 10",
              },
            ],
            hiddenTests: [
              {
                id: "py-zero",
                kind: "py-eval",
                label: "Handles zero limit cleanly",
                testCode: "assert clamp_budget(4, 0) == 0",
              },
            ],
            complexityHint: "O(1) time, O(1) space — pure boundary check.",
            hintLadder: [
              "Guard `limit <= 0` or `value <= 0` before comparing against `limit`.",
              "Use `max(0, min(value, max(0, limit)))`.",
            ],
            referenceSolution:
              "def clamp_budget(value, limit):\n    if limit <= 0 or value <= 0:\n        return 0\n    return min(value, limit)\n",
          },
        ],
      };
      return {
        block,
        summary: `Generated a **Python Exercise Variation** (\`edge-case\`) for \`${context.nodeTitle}\` with visible and hidden tests.`,
      };
    }

    const block: LessonBlock = {
      kind: "exercise-set",
      modeOrigin: "deliberate-practice",
      title: `Bonus Practice Variation · ${context.nodeTitle}`,
      exercises: [
        {
          id: `bonus-ts-${Date.now().toString(36)}`,
          title: "Edge-Case Invariant Check",
          difficulty: "edge-case",
          runtime: "typescript",
          prompt: `Implement \`enforceBound(current, limit)\` for "${context.nodeTitle}": return \`{ allowed: true, next: current + 1 }\` when \`limit > 0 && current < limit\`, otherwise return \`{ allowed: false, next: Math.max(0, Math.min(current, limit)) }\`.`,
          starterCode:
            "function enforceBound(current, limit) {\n  // TODO: guard limit <= 0 and boundary current === limit\n  return { allowed: true, next: current + 1 };\n}\n",
          visibleTests: [
            {
              id: "ts-allow",
              kind: "ts-eval",
              label: "Allows below limit",
              testCode:
                "const r = enforceBound(2, 5); return r.allowed === true && r.next === 3;",
            },
            {
              id: "ts-bound",
              kind: "ts-eval",
              label: "Rejects at exact boundary",
              testCode:
                "const r = enforceBound(5, 5); return r.allowed === false && r.next === 5;",
            },
          ],
          hiddenTests: [
            {
              id: "ts-zero",
              kind: "ts-eval",
              label: "Rejects zero/negative limit safely",
              testCode:
                "const r = enforceBound(0, 0); return r.allowed === false && r.next === 0;",
            },
          ],
          complexityHint: "O(1) time · verify inclusive vs. exclusive boundary.",
          hintLadder: [
            "Check `limit <= 0` first so zero-capacity configurations always fail closed.",
            "Compare `current < limit` strictly; at `current === limit`, return `allowed: false`.",
          ],
          referenceSolution:
            "function enforceBound(current, limit) {\n  if (limit <= 0 || current >= limit) {\n    return { allowed: false, next: Math.max(0, Math.min(current, limit)) };\n  }\n  return { allowed: true, next: current + 1 };\n}\n",
        },
      ],
    };
    return {
      block,
      summary: `Generated a **TypeScript Exercise Variation** (\`edge-case\`) for \`${context.nodeTitle}\` with visible + hidden assertions.`,
    };
  }

  // Default: grounded RetrievalGate checking live params, tribal override, or misconception
  const override = overrides[0];
  const misconception = context.learnerProfile.misconceptions[0];
  const prompt = override
    ? `In "${context.nodeTitle}", which rule takes precedence given ${override.sourceType.toUpperCase()} override "${override.title}"?`
    : firstParam
      ? `With live parameter \`${firstParam[0]}=${firstParam[1]}\` in "${context.nodeTitle}", which invariant must hold before scaling further?`
      : misconception
        ? `Check against your tracked misconception ("${misconception}"): what is the safest invariant in "${context.nodeTitle}"?`
        : `Active recall check for "${context.nodeTitle}": which statement preserves the lesson's primary invariant?`;

  const correctLabel = override
    ? `Follow the ${override.sourceType.toUpperCase()} tribal override (${override.title}) over older superseded specs.`
    : context.proseParagraphs[0]
      ? `Verify the primary invariant: ${context.proseParagraphs[0].slice(0, 120)}${context.proseParagraphs[0].length > 120 ? "…" : ""}`
      : `Enforce explicit bounds and verify boundary conditions before optimizing.`;

  const block: LessonBlock = {
    kind: "retrieval-gate",
    modeOrigin: "active-recall",
    timing: "interleaved-check",
    prompt,
    options: [
      {
        id: "opt-a",
        label: correctLabel,
        diagnosticFeedback:
          "Correct — this aligns directly with the authoritative lesson invariant and current provenance.",
      },
      {
        id: "opt-b",
        label:
          "Rely on legacy defaults without checking boundary conditions or newer overrides.",
        diagnosticFeedback:
          "Incorrect — ignoring boundary guards or newer overrides causes silent invariant violations.",
      },
      {
        id: "opt-c",
        label:
          "Skip verification checks on the hot path and rely on downstream retries.",
        diagnosticFeedback:
          "Incorrect — skipping local invariant checks turns local faults into cascading failures.",
      },
    ],
    correctOptionId: "opt-a",
  };

  return {
    block,
    summary: `Generated a grounded **Retrieval Check** for \`${context.nodeTitle}\`. Test it right here or click **Save to Lesson** to keep it in this node and Spaced Review.`,
  };
}

/**
 * Deterministic, citation-grounded Mentor responder for Browser / Static Player
 * mode (and fallback when a Desktop AI provider is unavailable). Adapts to all
 * 4 pedagogical stances, inspects live code buffers & failing assertions, honors
 * `tribal-override` provenance, and emits schema-validated bonus blocks.
 */
export function answerNodeQuestionLocally(
  context: NodeTutorContext,
  question: string,
  stance: MentorStance = "explain",
): NodeTutorResponse {
  const qTerms = extractQueryTerms(question);
  const qLower = question.toLowerCase();

  const asksAboutConflict =
    /\b(stale|override|supersed|conflict|old|legacy|policy|why|ban|outage|incident)\b/i.test(
      qLower,
    );
  const asksAboutSim =
    /\b(sim|param|scrub|value|current|slider|rate|capacity|window|alpha|beta|trial|conversion|loss|threshold)\b/i.test(
      qLower,
    );

  const overrides = context.citations.filter(
    (c) => c.status === "tribal-override",
  );
  const authoritative = context.citations.filter(
    (c) => c.status === "authoritative",
  );
  const superseded = context.citations.filter(
    (c) => c.status === "superseded-by-newer",
  );

  const citedIds: string[] = [];
  if (overrides[0]) citedIds.push(overrides[0].id);
  else if (authoritative[0]) citedIds.push(authoritative[0].id);

  // Stance 4: Generate Bonus Exercise
  if (stance === "generate-exercise") {
    const { block, summary } = buildGroundedBonusBlock(context, question);
    const validated = validateBonusExerciseBlock(block);
    return {
      reply: summary,
      citedIds: [...new Set(citedIds)],
      providerLabel: "Grounded Book Mentor · Exercise Generator",
      generatedBlock: validated.ok ? validated.block : undefined,
      generatedBlockError: validated.ok ? undefined : validated.error,
    };
  }

  const failingBuffers = context.codeBuffers.filter(
    (b) => b.failedAssertions.length > 0,
  );
  const paramEntries = Object.entries(context.liveParams);
  const formatParams = () =>
    paramEntries
      .map(([k, v]) => {
        const spec = context.paramSpecs[k];
        const unit = spec?.unit ? ` ${spec.unit}` : "";
        return `\`${k}=${v}${unit}\``;
      })
      .join(", ");

  // Stance 3: Review My Work
  if (stance === "review") {
    const parts: string[] = [];
    if (context.projectMilestone) {
      const pm = context.projectMilestone;
      const testLine =
        pm.lastTestPassed === true
          ? "Latest local test run **passed** — verify edge cases and rubric items before marking complete."
          : pm.lastTestPassed === false
            ? `Latest local test run **failed** on \`${pm.milestoneTitle}\`. Inspect the first failing assertion in your test log before editing unrelated files.`
            : `No local test run recorded yet for \`${pm.milestoneTitle}\`. Run the allowlisted test suite to establish a baseline.`;
      parts.push(testLine);
      if (pm.rubric.length > 0) {
        parts.push(`Key rubric check: ${pm.rubric[0]}`);
      }
      if (pm.lastAuditSummary) {
        parts.push(`Latest diff audit summary: ${pm.lastAuditSummary}`);
      }
    }

    if (failingBuffers.length > 0) {
      const buf = failingBuffers[0]!;
      parts.push(
        `In **${buf.label}** (\`${buf.runtime}\`, ${buf.passedCount}/${buf.totalCount} passing), focus first on: ${buf.failedAssertions.slice(0, 2).join(" · ")}.`,
      );
      if (context.localHint) {
        parts.push(`Try this first: ${context.localHint}`);
      } else if (!buf.modified) {
        parts.push(
          "Your editor still matches the starter/broken code — change the failing guard or condition and re-run assertions.",
        );
      }
    } else if (context.codeBuffers.length > 0) {
      const buf = context.codeBuffers[0]!;
      parts.push(
        buf.modified
          ? `Reviewed **${buf.label}** (\`${buf.runtime}\`): ${buf.passedCount}/${buf.totalCount} assertions currently recorded. Run all visible & hidden checks to verify boundary inputs.`
          : `**${buf.label}** (\`${buf.runtime}\`) is still on its initial starter buffer. Draft an implementation and run assertions so I can review concrete failures.`,
      );
    }

    if (context.designNotes.length > 0) {
      parts.push(`Design choices recorded: ${context.designNotes[0]}.`);
    }

    if (context.learnerProfile.misconceptions.length > 0) {
      parts.push(
        `Watchlist from your Mentor Memory: \`${context.learnerProfile.misconceptions[0]}\` — double-check that your current implementation avoids this trap.`,
      );
    }

    if (parts.length === 0) {
      parts.push(
        `No active code draft or failing assertions on "${context.nodeTitle}" yet. Edit a sandbox/exercise or run a project test suite, then ask me to review.`,
      );
    }

    return {
      reply: parts.join("\n\n"),
      citedIds: [...new Set(citedIds)],
      providerLabel: "Grounded Book Mentor · Review Mode",
    };
  }

  // Stance 1: Socratic Guide
  if (stance === "socratic") {
    const parts: string[] = [];
    if (failingBuffers.length > 0) {
      const buf = failingBuffers[0]!;
      parts.push(
        `Before changing code in **${buf.label}**, look at the failing check \`${buf.failedAssertions[0]}\`: what input state causes your current branch to return the wrong result?`,
      );
      if (context.localHint) parts.push(`Trace this idea: ${context.localHint}`);
    } else if (context.projectMilestone) {
      const pm = context.projectMilestone;
      parts.push(
        `For milestone **${pm.milestoneTitle}**, which acceptance check is most likely to break on empty, duplicate, or out-of-order inputs?`,
      );
    } else if (paramEntries.length > 0) {
      parts.push(
        `Look at your current simulation state (${formatParams()}): if you double \`${paramEntries[0]![0]}\`, which invariant in "${context.nodeTitle}" breaks first—and why?`,
      );
    } else {
      parts.push(
        `In your own words, what is the single invariant in "${context.nodeTitle}" that must never be violated, even under boundary inputs?`,
      );
    }

    if (overrides.length > 0) {
      const ovr = overrides[0]!;
      parts.push(
        `Hint from authoritative override (${ovr.sourceType.toUpperCase()} ${ovr.timestamp.slice(0, 10)}): how does **${ovr.title}** constrain your answer?`,
      );
    } else if (context.learnerProfile.misconceptions.length > 0) {
      parts.push(
        `Self-check against your saved watchlist: does your reasoning avoid "${context.learnerProfile.misconceptions[0]}"?`,
      );
    }

    return {
      reply: parts.join("\n\n"),
      citedIds: [...new Set(citedIds)],
      providerLabel: "Grounded Book Mentor · Socratic Mode",
    };
  }

  // Stance 2 (default): Explain / Analogize
  const scoredParagraphs = context.proseParagraphs
    .map((para, idx) => {
      const pLower = para.toLowerCase();
      const score = qTerms.reduce(
        (acc, term) => acc + (pLower.includes(term) ? 1 : 0),
        0,
      );
      return { para, idx, score };
    })
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  const depthLimit =
    context.learnerProfile.explanationDepth === "concise"
      ? 1
      : context.learnerProfile.explanationDepth === "in-depth"
        ? 3
        : 2;

  const topParagraphs = scoredParagraphs
    .filter((p) => p.score > 0)
    .slice(0, depthLimit)
    .map((p) => p.para);

  const selectedProse =
    topParagraphs.length > 0
      ? topParagraphs
      : context.proseParagraphs.slice(0, 1);

  const parts: string[] = [];

  if (selectedProse.length > 0) {
    parts.push(selectedProse.join("\n\n"));
  }

  if (paramEntries.length > 0 && (asksAboutSim || topParagraphs.length === 0)) {
    parts.push(`Live simulation state on this node: ${formatParams()}.`);
  }

  if (
    overrides.length > 0 &&
    (asksAboutConflict || topParagraphs.length > 0 || parts.length === 0)
  ) {
    const ovr = overrides[0]!;
    const note = ovr.conflictNote ? ` — ${ovr.conflictNote}` : "";
    parts.push(
      `Authoritative override (${ovr.sourceType.toUpperCase()} ${ovr.timestamp.slice(0, 10)}): ${ovr.title}${note}`,
    );
  }

  if (asksAboutConflict && superseded.length > 0) {
    const stale = superseded[0]!;
    citedIds.push(stale.id);
    parts.push(
      `Superseded reference (${stale.sourceType.toUpperCase()} ${stale.timestamp.slice(0, 10)}): ${stale.title} — do not follow this legacy spec.`,
    );
  }

  if (failingBuffers.length > 0 && context.learnerProfile.explanationDepth !== "concise") {
    const buf = failingBuffers[0]!;
    parts.push(
      `Live buffer note (**${buf.label}**): ${buf.failedAssertions.length} assertion(s) currently failing — switch stance to **Review** for a targeted check.`,
    );
  }

  if (parts.length === 0) {
    parts.push(
      `This node focuses on "${context.nodeTitle}". Inspect the prose and simulation parameters above, or connect a Desktop Studio AI provider in Settings for open-ended follow-ups.`,
    );
  }

  return {
    reply: parts.join("\n\n"),
    citedIds: [...new Set(citedIds)],
    providerLabel: "Citation-Grounded Node Index",
  };
}
