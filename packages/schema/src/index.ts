import { z } from "zod";

export const DesignStudioId = z.enum([
  "editorial", // Editorial Lab: Long-form serif + wide frameless simulation stages
  "instrument", // Precision Instrument: High-density split workbench + keyboard rail
  "spatial", // Spatial Studio: Infinite pan/zoom DAG canvas + inline drafting sheets
]);

export const LearningModeId = z.enum([
  "ultralearning", // Scott Young: Directness & Isolated Sub-skill Drill
  "make-it-stick", // Brown/Roediger: Pre-test Retrieval & Interleaving
  "deliberate-practice", // Anders Ericsson (Peak): Fault-Injection & Tight Telemetry
  "explorable", // Sweller / Bret Victor: Dual-Coding Scrubbable State Models
  "teach-back", // Oakley / Feynman: Skeptical Teammate Challenger
  "bloom-2sigma", // Benjamin Bloom: Adaptive Calibration & Mastery Gates
]);

export const CourseRequestSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  topic: z.string().min(3),
  goal: z.enum([
    "conceptual-fluency",
    "on-call-readiness",
    "build-from-scratch",
    "exam-mastery",
  ]),
  timeBudget: z.object({
    days: z.number().int().min(1).max(60),
    minutesPerDay: z.number().int().min(15).max(360),
  }),
  priorKnowledge: z.enum(["novice", "intermediate", "senior-adjacent"]),
  // Composable mode mixer: weights sum to 100
  modeWeights: z.record(LearningModeId, z.number().min(0).max(100)),
  sources: z.object({
    useWebSearch: z.boolean().default(true),
    useContext7: z.boolean().default(true),
    confluenceSpaces: z.array(z.string()).default([]),
    jiraProjects: z.array(z.string()).default([]),
    slackChannels: z.array(z.string()).default([]),
    githubRepos: z.array(z.string()).default([]),
    localPaths: z.array(z.string()).default([]),
  }),
  preferredStudio: DesignStudioId.default("editorial"),
  // When false, the player pins the learner to preferredStudio
  allowDynamicStudioSwitch: z.boolean().default(true),
});

export const ProvenanceCitationSchema = z.object({
  id: z.string(),
  sourceType: z.enum([
    "confluence",
    "jira",
    "slack",
    "github",
    "google-doc",
    "web",
    "paper",
  ]),
  title: z.string(),
  uri: z.string().optional(),
  timestamp: z.string(), // ISO date
  status: z.enum(["authoritative", "superseded-by-newer", "tribal-override"]),
  conflictNote: z.string().optional(), // e.g., "Slack #inc-402 (2026-11) overrides 2024 Confluence retry limit"
});

export const WidgetParamSpecSchema = z.object({
  min: z.number(),
  max: z.number(),
  step: z.number().positive().default(1),
  unit: z.string().optional(),
  label: z.string().optional(),
  precision: z.number().int().min(0).max(6).optional(),
});

export const FaultAssertionSpecSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    kind: z.literal("json-field"),
    path: z.string().min(1),
    op: z.enum([
      "eq",
      "neq",
      "gt",
      "gte",
      "lt",
      "lte",
      "includes",
      "matches",
      "exists",
    ]),
    expected: z.unknown().optional(),
    failureMessage: z.string().optional(),
  }),
  z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    kind: z.literal("code-pattern"),
    pattern: z.string().min(1),
    flags: z.string().optional(),
    negate: z.boolean().optional(),
    failureMessage: z.string().optional(),
  }),
  z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    kind: z.literal("ts-eval"),
    testCode: z.string().min(1),
    failureMessage: z.string().optional(),
  }),
]);

export const LessonBlockSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("prose"),
    markdown: z.string(), // Supports inline {{scrub:varName}} tokens
    citationIds: z.array(z.string()).default([]),
  }),
  z.object({
    kind: z.literal("retrieval-gate"),
    modeOrigin: z.literal("make-it-stick"),
    timing: z.enum(["pre-test", "interleaved-check"]),
    prompt: z.string(),
    options: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        diagnosticFeedback: z.string(),
      }),
    ),
    correctOptionId: z.string(),
  }),
  z.object({
    kind: z.literal("interactive-widget"),
    modeOrigin: z.enum(["explorable", "ultralearning"]),
    widgetComponent: z.string(), // Export name inside courses/<slug>/widgets/
    caption: z.string(),
    initialParams: z.record(z.string(), z.number()),
    paramSpecs: z.record(z.string(), WidgetParamSpecSchema).optional(),
  }),
  z.object({
    kind: z.literal("fault-sandbox"),
    modeOrigin: z.enum(["deliberate-practice", "ultralearning"]),
    runtime: z.enum(["typescript", "python-pyodide", "sql", "json-payload"]),
    scenarioTitle: z.string(),
    brokenCode: z.string(),
    hintLadder: z.array(z.string()).min(1).max(3),
    assertionsDescription: z.string(),
    assertions: z.array(FaultAssertionSpecSchema).optional(),
    referenceSolution: z.string().optional(),
  }),
  z.object({
    kind: z.literal("feynman-challenger"),
    modeOrigin: z.literal("teach-back"),
    persona: z.string(), // e.g., "Skeptical Staff SRE"
    openingChallenge: z.string(),
    edgeCaseProbes: z.array(z.string()).min(2),
    rubricKeyPoints: z.array(z.string()).min(2),
  }),
]);

export const ConceptNodeSchema = z.object({
  id: z.string(),
  title: z.string(),
  dayIndex: z.number().int().min(1),
  estimatedMinutes: z.number().int().min(5),
  prerequisites: z.array(z.string()),
  prunedByTimeBudget: z.boolean().default(false),
  pruneReason: z.string().optional(),
  activeModes: z.array(LearningModeId),
  position: z.object({ x: z.number(), y: z.number() }), // Used directly by Spatial Studio & DAG bar
  blocks: z.array(LessonBlockSchema),
});

export const CourseManifestSchema = z.object({
  version: z.literal("1.0"),
  compiledAt: z.string(),
  request: CourseRequestSchema,
  citations: z.array(ProvenanceCitationSchema),
  calibrationQuestions: z.array(
    z.object({
      id: z.string(),
      unlocksNodeId: z.string(), // Passing this pre-masters the node (Bloom 2-Sigma)
      question: z.string(),
      options: z.array(z.string()),
      correctIndex: z.number().int(),
    }),
  ),
  nodes: z.array(ConceptNodeSchema),
  capstone: z.object({
    title: z.string(),
    brief: z.string(),
    estimatedMinutes: z.number().int(),
    evaluationRubric: z.array(z.string()),
  }),
});

export type DesignStudio = z.infer<typeof DesignStudioId>;
export type LearningMode = z.infer<typeof LearningModeId>;
export type CourseRequest = z.infer<typeof CourseRequestSchema>;
export type CourseRequestInput = z.input<typeof CourseRequestSchema>;
export type CourseManifest = z.infer<typeof CourseManifestSchema>;
export type FaultAssertionSpec = z.infer<typeof FaultAssertionSpecSchema>;
export type WidgetParamSpec = z.infer<typeof WidgetParamSpecSchema>;
