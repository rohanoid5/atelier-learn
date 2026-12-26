import { z } from "zod";

export const DesignStudioId = z.enum([
  "editorial", // Editorial Lab: Long-form serif + wide frameless simulation stages
  "instrument", // Precision Instrument: High-density split workbench + keyboard rail
  "spatial", // Spatial Studio: Infinite pan/zoom DAG canvas + inline drafting sheets
]);

export const LearningModeId = z.enum([
  "real-world-practice", // Real schemas, payloads and commands instead of foo/bar
  "active-recall", // Pre-test retrieval & interleaved checks
  "deliberate-practice", // Fault injection with tight feedback
  "explorable", // Prose coupled to scrubbable simulations
  "teach-back", // Explaining to a skeptical teammate
  "skip-what-you-know", // Calibration that unlocks foundational nodes
]);

/** Names used before the modes were renamed. Saved courses, drafts and backups may still contain them. */
const LEGACY_LEARNING_MODE_IDS = new Map<unknown, z.infer<typeof LearningModeId>>([
  ["ultralearning", "real-world-practice"],
  ["make-it-stick", "active-recall"],
  ["bloom-2sigma", "skip-what-you-know"],
]);

const upgradeModeId = (raw: unknown): unknown => LEGACY_LEARNING_MODE_IDS.get(raw) ?? raw;

/** Renames legacy mode keys in a weights record. A current key wins over its legacy twin. */
export function upgradeModeWeights<T>(raw: T): T {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const id = String(upgradeModeId(key));
    if (id === key || !(id in raw)) out[id] = value;
  }
  return out as T;
}

function upgradeBlockKind(raw: unknown): unknown {
  return raw && typeof raw === "object" && "kind" in raw && raw.kind === "feynman-challenger"
    ? { ...raw, kind: "teach-back-challenge" }
    : raw;
}

export const CourseFormatId = z.enum([
  "sprint", // Single-manifest Study Sprint (courses/<slug>/manifest.json)
  "book", // Multi-chapter Interactive Book (courses/<slug>/book.json + chapters/*)
]);

export const MAX_BUDGET_DAYS: Record<z.infer<typeof CourseFormatId>, number> = {
  sprint: 60,
  book: 84,
};

export const CourseRequestSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  format: CourseFormatId.default("sprint"),
  topic: z.string().min(3),
  goal: z.enum([
    "conceptual-fluency",
    "on-call-readiness",
    "build-from-scratch",
    "exam-mastery",
  ]),
  timeBudget: z.object({
    days: z.number().int().min(1).max(MAX_BUDGET_DAYS.book),
    minutesPerDay: z.number().int().min(15).max(360),
  }),
  priorKnowledge: z.enum(["novice", "intermediate", "senior-adjacent"]),
  // Composable mode mixer: weights sum to 100
  modeWeights: z.preprocess(
    upgradeModeWeights,
    z.record(LearningModeId, z.number().min(0).max(100)),
  ),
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
}).superRefine((request, ctx) => {
  const maxDays = MAX_BUDGET_DAYS[request.format];
  if (request.timeBudget.days > maxDays) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["timeBudget", "days"],
      message: `must be at most ${maxDays} days for format "${request.format}"`,
    });
  }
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
  z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    kind: z.literal("py-eval"),
    testCode: z.string().min(1),
    failureMessage: z.string().optional(),
  }),
]);

export const SandboxRuntimeId = z.enum([
  "typescript",
  "python-pyodide",
  "sql",
  "json-payload",
]);

export const WorkedExampleStepSchema = z.object({
  title: z.string().min(1),
  explanation: z.string().min(1),
  highlightLines: z.array(z.number().int().min(1)).default([]),
  annotations: z.record(z.string(), z.string()).optional(),
  stateRows: z.array(z.record(z.string(), z.string())).default([]),
  callout: z.string().optional(),
});

export const ExerciseDifficultyId = z.enum([
  "warmup",
  "core",
  "edge-case",
  "interview-twist",
]);

export const ExerciseItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).optional(),
  difficulty: ExerciseDifficultyId,
  runtime: SandboxRuntimeId,
  prompt: z.string().min(1),
  starterCode: z.string(),
  visibleTests: z.array(FaultAssertionSpecSchema).min(1),
  hiddenTests: z.array(FaultAssertionSpecSchema).default([]),
  complexityHint: z.string().optional(),
  hintLadder: z.array(z.string()).min(1).max(3),
  referenceSolution: z.string().optional(),
});

const FORMULA_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export const EstimatorInputSchema = z
  .object({
    id: z.string().regex(FORMULA_IDENT_RE, "must be a valid identifier"),
    label: z.string().min(1),
    default: z.number(),
    min: z.number(),
    max: z.number(),
    step: z.number().positive().default(1),
    unit: z.string().optional(),
    precision: z.number().int().min(0).max(6).optional(),
  })
  .superRefine((input, ctx) => {
    if (input.min > input.max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["min"],
        message: "min must be <= max",
      });
    }
    if (input.default < input.min || input.default > input.max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["default"],
        message: "default must be within [min, max]",
      });
    }
  });

export const EstimatorFormulaSchema = z.object({
  id: z.string().regex(FORMULA_IDENT_RE, "must be a valid identifier"),
  label: z.string().min(1),
  expression: z.string().min(1),
  unit: z.string().optional(),
  precision: z.number().int().min(0).max(6).optional(),
  minExpected: z.number().optional(),
  maxExpected: z.number().optional(),
  note: z.string().optional(),
});

export const DesignEstimatorSchema = z.object({
  inputs: z.array(EstimatorInputSchema).min(1),
  formulas: z.array(EstimatorFormulaSchema).min(1),
});

export const DesignDecisionOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  tradeOffs: z.string().min(1),
  failureModes: z.string().min(1),
  latencyImpact: z.string().min(1),
  costImpact: z.string().min(1),
  recommended: z.boolean(),
  rationale: z.string().optional(),
});

export const DesignDecisionCardSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  options: z.array(DesignDecisionOptionSchema).min(2),
});

const CurrentLessonBlockSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("prose"),
    markdown: z.string(), // Supports inline {{scrub:varName}} tokens
    citationIds: z.array(z.string()).default([]),
  }),
  z.object({
    kind: z.literal("retrieval-gate"),
    modeOrigin: z.preprocess(upgradeModeId, z.literal("active-recall")),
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
    modeOrigin: z.preprocess(upgradeModeId, z.enum(["explorable", "real-world-practice"])),
    widgetComponent: z.string(), // Export name inside courses/<slug>/widgets/
    caption: z.string(),
    initialParams: z.record(z.string(), z.number()),
    paramSpecs: z.record(z.string(), WidgetParamSpecSchema).optional(),
  }),
  z.object({
    kind: z.literal("fault-sandbox"),
    modeOrigin: z.preprocess(
      upgradeModeId,
      z.enum(["deliberate-practice", "real-world-practice"]),
    ),
    runtime: SandboxRuntimeId,
    scenarioTitle: z.string(),
    brokenCode: z.string(),
    hintLadder: z.array(z.string()).min(1).max(3),
    assertionsDescription: z.string(),
    assertions: z.array(FaultAssertionSpecSchema).optional(),
    referenceSolution: z.string().optional(),
  }),
  z.object({
    kind: z.literal("teach-back-challenge"),
    modeOrigin: z.literal("teach-back"),
    persona: z.string(), // e.g., "Skeptical Staff SRE"
    openingChallenge: z.string(),
    edgeCaseProbes: z.array(z.string()).min(2),
    rubricKeyPoints: z.array(z.string()).min(2),
  }),
  z.object({
    kind: z.literal("worked-example"),
    modeOrigin: z.preprocess(upgradeModeId, LearningModeId.optional()),
    title: z.string().min(1),
    language: z.string().optional(),
    code: z.string().optional(),
    steps: z.array(WorkedExampleStepSchema).min(1),
  }),
  z.object({
    kind: z.literal("exercise-set"),
    modeOrigin: z.preprocess(upgradeModeId, LearningModeId.optional()),
    title: z.string().min(1),
    exercises: z.array(ExerciseItemSchema).min(1),
  }),
  z.object({
    kind: z.literal("design-drill"),
    modeOrigin: z.preprocess(upgradeModeId, LearningModeId.optional()),
    title: z.string().min(1),
    scenario: z.string().min(1),
    estimator: DesignEstimatorSchema.optional(),
    decisionCards: z.array(DesignDecisionCardSchema).default([]),
  }),
]);

export const LessonBlockSchema = z.preprocess(upgradeBlockKind, CurrentLessonBlockSchema);

export const ConceptNodeSchema = z.object({
  id: z.string(),
  title: z.string(),
  dayIndex: z.number().int().min(1),
  estimatedMinutes: z.number().int().min(5),
  prerequisites: z.array(z.string()),
  prunedByTimeBudget: z.boolean().default(false),
  pruneReason: z.string().optional(),
  activeModes: z.array(z.preprocess(upgradeModeId, LearningModeId)),
  position: z.object({ x: z.number(), y: z.number() }), // Used directly by Spatial Studio & DAG bar
  blocks: z.array(LessonBlockSchema),
});

export const CalibrationQuestionSchema = z.object({
  id: z.string(),
  unlocksNodeId: z.string(), // Passing this pre-masters the node
  question: z.string(),
  options: z.array(z.string()),
  correctIndex: z.number().int(),
});

export const CourseManifestSchema = z.object({
  version: z.literal("1.0"),
  compiledAt: z.string(),
  request: CourseRequestSchema,
  citations: z.array(ProvenanceCitationSchema),
  calibrationQuestions: z.array(CalibrationQuestionSchema),
  nodes: z.array(ConceptNodeSchema),
  capstone: z.object({
    title: z.string(),
    brief: z.string(),
    estimatedMinutes: z.number().int(),
    evaluationRubric: z.array(z.string()),
  }),
});

// ---------------------------------------------------------------------------
// Interactive Books (courses/<slug>/book.json + chapters/<chapterId>/manifest.json)
// ---------------------------------------------------------------------------

/** Kebab-case id that is safe as both a folder name and a URL parameter. */
export const BookEntityIdSchema = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "must be lowercase kebab-case");

export const LessonOutlineSchema = z.object({
  id: BookEntityIdSchema, // Becomes the ConceptNode id in the compiled chapter
  title: z.string().trim().min(1),
  objective: z.string().default(""),
  estimatedMinutes: z.number().int().min(5),
});

export const ChapterStatusId = z.enum(["planned", "compiling", "ready"]);

/** Read-only sources scoped to one chapter, added to the book-level request.sources. */
export const ChapterSourcesSchema = z.object({
  confluenceSpaces: z.array(z.string()).default([]),
  jiraProjects: z.array(z.string()).default([]),
  slackChannels: z.array(z.string()).default([]),
  githubRepos: z.array(z.string()).default([]),
  localPaths: z.array(z.string()).default([]),
});

export const BookChapterSchema = z.object({
  id: BookEntityIdSchema,
  order: z.number().int().min(1),
  title: z.string().trim().min(1),
  summary: z.string(),
  estimatedMinutes: z.number().int().min(5),
  prerequisites: z.array(BookEntityIdSchema), // Earlier chapter ids
  status: ChapterStatusId.default("planned"),
  lessonOutlines: z.array(LessonOutlineSchema).min(1),
  plannedVisualizers: z.array(z.string()).default([]),
  chapterSources: ChapterSourcesSchema.optional(),
});

export const ProjectMilestoneSchema = z.object({
  id: BookEntityIdSchema,
  title: z.string().trim().min(1),
  brief: z.string(),
  acceptanceChecks: z.array(z.string()).default([]),
  rubric: z.array(z.string()).default([]),
});

export const MilestoneProjectSchema = z.object({
  id: BookEntityIdSchema,
  title: z.string().trim().min(1),
  unlocksAfterChapterId: BookEntityIdSchema,
  estimatedMinutes: z.number().int().min(5),
  brief: z.string(),
  supportsLocalWorkspace: z.boolean().default(false),
  milestones: z.array(ProjectMilestoneSchema).min(1),
});

export const BookBlueprintSchema = z.object({
  version: z.literal("1.0"),
  compiledAt: z.string(),
  request: CourseRequestSchema,
  chapters: z.array(BookChapterSchema).min(1),
  projects: z.array(MilestoneProjectSchema).default([]),
});

/** One compiled chapter. Node dayIndex is chapter-relative, starting at 1. */
export const ChapterManifestSchema = z.object({
  version: z.literal("1.0"),
  compiledAt: z.string(),
  bookSlug: z.string().regex(/^[a-z0-9-]+$/),
  chapterId: BookEntityIdSchema,
  citations: z.array(ProvenanceCitationSchema),
  calibrationQuestions: z.array(CalibrationQuestionSchema),
  nodes: z.array(ConceptNodeSchema).min(1),
});

export interface SchemaIssue {
  path: string;
  message: string;
}

function findDuplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return [...duplicates];
}

/** Cross-field book.json rules that the structural schema cannot express. */
export function validateBookBlueprintSemantics(
  book: BookBlueprint,
  expectedSlug?: string,
): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const { request, chapters, projects } = book;

  if (request.format !== "book") {
    issues.push({ path: "request.format", message: 'must be "book" in book.json' });
  }
  if (expectedSlug !== undefined && request.slug !== expectedSlug) {
    issues.push({
      path: "request.slug",
      message: `"${request.slug}" does not match folder name "${expectedSlug}"`,
    });
  }
  const weightTotal = Object.values(request.modeWeights).reduce((a, b) => a + b, 0);
  if (weightTotal !== 100) {
    issues.push({
      path: "request.modeWeights",
      message: `modeWeights must sum to 100 (got ${weightTotal})`,
    });
  }

  for (const id of findDuplicates(chapters.map((c) => c.id))) {
    issues.push({ path: "chapters", message: `Duplicate chapter id "${id}"` });
  }

  const earlierIds = new Set<string>();
  chapters.forEach((chapter, index) => {
    const path = `chapters.${index}`;
    if (chapter.order !== index + 1) {
      issues.push({
        path: `${path}.order`,
        message: `Chapter "${chapter.id}" order must be ${index + 1} (got ${chapter.order})`,
      });
    }
    for (const prereq of chapter.prerequisites) {
      if (!earlierIds.has(prereq)) {
        issues.push({
          path: `${path}.prerequisites`,
          message: `Chapter "${chapter.id}" prerequisite "${prereq}" must be an earlier chapter`,
        });
      }
    }
    for (const id of findDuplicates(chapter.lessonOutlines.map((l) => l.id))) {
      issues.push({
        path: `${path}.lessonOutlines`,
        message: `Chapter "${chapter.id}" has duplicate lesson id "${id}"`,
      });
    }
    const lessonMinutes = chapter.lessonOutlines.reduce(
      (sum, lesson) => sum + lesson.estimatedMinutes,
      0,
    );
    if (lessonMinutes > chapter.estimatedMinutes) {
      issues.push({
        path: `${path}.estimatedMinutes`,
        message: `Chapter "${chapter.id}" lessons total ${lessonMinutes}m but the chapter allows ${chapter.estimatedMinutes}m`,
      });
    }
    earlierIds.add(chapter.id);
  });

  for (const id of findDuplicates(projects.map((p) => p.id))) {
    issues.push({ path: "projects", message: `Duplicate project id "${id}"` });
  }
  projects.forEach((project, index) => {
    if (!earlierIds.has(project.unlocksAfterChapterId)) {
      issues.push({
        path: `projects.${index}.unlocksAfterChapterId`,
        message: `Project "${project.id}" unlocks after unknown chapter "${project.unlocksAfterChapterId}"`,
      });
    }
    for (const id of findDuplicates(project.milestones.map((m) => m.id))) {
      issues.push({
        path: `projects.${index}.milestones`,
        message: `Project "${project.id}" has duplicate milestone id "${id}"`,
      });
    }
  });

  const plannedMinutes = totalBookMinutes(book);
  const budgetMinutes = request.timeBudget.days * request.timeBudget.minutesPerDay;
  if (plannedMinutes > budgetMinutes) {
    issues.push({
      path: "request.timeBudget",
      message: `Book minutes (${plannedMinutes}m) exceed time budget (${budgetMinutes}m)`,
    });
  }

  return issues;
}

/**
 * True when compiled nodes still cover every planned lesson. A syllabus edit that
 * adds or renames a lesson makes the compiled chapter stale until it is recompiled.
 */
export function chapterCoversOutline(
  chapter: Pick<BookChapter, "lessonOutlines">,
  nodes: ReadonlyArray<{ id: string }>,
): boolean {
  const nodeIds = new Set(nodes.map((node) => node.id));
  return chapter.lessonOutlines.every((lesson) => nodeIds.has(lesson.id));
}

export function totalBookMinutes(
  book: Pick<BookBlueprint, "chapters" | "projects">,
): number {
  return [...book.chapters, ...book.projects].reduce(
    (sum, item) => sum + item.estimatedMinutes,
    0,
  );
}

export type DesignStudio = z.infer<typeof DesignStudioId>;
export type LearningMode = z.infer<typeof LearningModeId>;
export type CourseRequest = z.infer<typeof CourseRequestSchema>;
export type CourseRequestInput = z.input<typeof CourseRequestSchema>;
export type CourseManifest = z.infer<typeof CourseManifestSchema>;
export type FaultAssertionSpec = z.infer<typeof FaultAssertionSpecSchema>;
export type WidgetParamSpec = z.infer<typeof WidgetParamSpecSchema>;
export type CourseFormat = z.infer<typeof CourseFormatId>;
export type LessonBlock = z.infer<typeof LessonBlockSchema>;
export type WorkedExampleStep = z.infer<typeof WorkedExampleStepSchema>;
export type ExerciseDifficulty = z.infer<typeof ExerciseDifficultyId>;
export type ExerciseItem = z.infer<typeof ExerciseItemSchema>;
export type EstimatorInput = z.infer<typeof EstimatorInputSchema>;
export type EstimatorFormula = z.infer<typeof EstimatorFormulaSchema>;
export type DesignEstimator = z.infer<typeof DesignEstimatorSchema>;
export type DesignDecisionOption = z.infer<typeof DesignDecisionOptionSchema>;
export type DesignDecisionCard = z.infer<typeof DesignDecisionCardSchema>;
export type LessonOutline = z.infer<typeof LessonOutlineSchema>;
export type ChapterSources = z.infer<typeof ChapterSourcesSchema>;
export type BookChapter = z.infer<typeof BookChapterSchema>;
export type MilestoneProject = z.infer<typeof MilestoneProjectSchema>;
export type BookBlueprint = z.infer<typeof BookBlueprintSchema>;
export type ChapterManifest = z.infer<typeof ChapterManifestSchema>;
