import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LessonBlock, MilestoneProject } from "@atelier/schema";
import {
  createDefaultDesignDrillState,
  createDefaultExerciseItemState,
  DesignDrill,
  ExerciseSet,
  FaultSandbox,
  InlineFormattedText,
  RetrievalGate,
  WorkedExampleStepper,
  type DesignDrillState,
  type ExerciseSetProblem,
  type ExerciseSetState,
  type FaultSandboxState,
  type RetrievalGateState,
} from "@atelier/ui-primitives";
import { isEditableTarget } from "../../design-system";
import { useFlag } from "../../flags";
import { MentorInsights } from "./MentorCoaching";
import {
  formatActiveProviderLabel,
  getAiProviderAdapter,
  isDesktopRuntime,
  type MentorStance,
} from "../../platform";
import {
  defaultRetrievalState,
  defaultSandboxState,
  useCourseRuntime,
} from "../../runtime/CourseRuntimeContext";
import type { ExplanationDepth } from "../../runtime/persistence";
import {
  answerNodeQuestionLocally,
  buildNodeTutorContext,
  MENTOR_STANCES,
  validateBonusExerciseBlock,
} from "./nodeTutor";
import {
  evaluateExerciseAssertions,
  evaluateSandboxAssertions,
} from "./sandboxRunner";

interface MentorTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  stance?: MentorStance;
  citedIds?: string[];
  providerLabel?: string;
  generatedBlock?: LessonBlock;
  generatedBlockError?: string;
  savedToNodeId?: string;
}

const DEPTH_OPTIONS: ReadonlyArray<{ id: ExplanationDepth; label: string }> = [
  { id: "concise", label: "Concise" },
  { id: "balanced", label: "Balanced" },
  { id: "in-depth", label: "In-Depth" },
];

const KIND_LABELS: Record<LessonBlock["kind"], string> = {
  prose: "Prose",
  "retrieval-gate": "Retrieval Check",
  "interactive-widget": "Simulation",
  "fault-sandbox": "Fault Sandbox",
  "teach-back-challenge": "Teach-Back",
  "worked-example": "Worked Example",
  "exercise-set": "Practice Variation",
  "design-drill": "Design Drill",
};

function BonusBlockPreview({
  block,
  saved,
  targetLessonTitle,
  canSave,
  onSave,
}: {
  block: LessonBlock;
  saved: boolean;
  targetLessonTitle: string;
  canSave: boolean;
  onSave: () => void;
}) {
  const [retrievalState, setRetrievalState] = useState<RetrievalGateState>(
    defaultRetrievalState,
  );
  const [workedStep, setWorkedStep] = useState(0);
  const [sandboxState, setSandboxState] = useState<FaultSandboxState>(() =>
    block.kind === "fault-sandbox"
      ? defaultSandboxState(block.brokenCode)
      : defaultSandboxState(""),
  );
  const [exerciseState, setExerciseState] = useState<ExerciseSetState>(() => {
    if (block.kind !== "exercise-set") {
      return { activeExerciseId: "", items: {} };
    }
    const items: ExerciseSetState["items"] = {};
    for (const ex of block.exercises) {
      items[ex.id] = createDefaultExerciseItemState(ex.starterCode);
    }
    return {
      activeExerciseId: block.exercises[0]?.id ?? "",
      items,
    };
  });
  const [designState, setDesignState] = useState<DesignDrillState>(() =>
    block.kind === "design-drill"
      ? createDefaultDesignDrillState(block.estimator?.inputs ?? [])
      : createDefaultDesignDrillState([]),
  );

  const exerciseProblems = useMemo<ExerciseSetProblem[]>(() => {
    if (block.kind !== "exercise-set") return [];
    return block.exercises.map((ex) => ({
      id: ex.id,
      title: ex.title,
      difficulty: ex.difficulty,
      runtime: ex.runtime,
      prompt: ex.prompt,
      starterCode: ex.starterCode,
      visibleTestCount: ex.visibleTests.length,
      hiddenTestCount: ex.hiddenTests.length,
      complexityHint: ex.complexityHint,
      hintLadder: ex.hintLadder,
      referenceSolution: ex.referenceSolution,
    }));
  }, [block]);

  return (
    <div className="al-mentor__preview" data-testid="mentor-bonus-preview">
      <div className="al-mentor__preview-head">
        <span className="al-bonus-block__badge">PREVIEW · {KIND_LABELS[block.kind]}</span>
        <button
          type="button"
          className={
            saved
              ? "al-course-btn"
              : "al-course-btn al-course-btn--primary"
          }
          disabled={saved || !canSave}
          onClick={onSave}
          data-testid="mentor-save-bonus-btn"
        >
          {saved ? "Saved to Lesson ✓" : "Save to Lesson"}
        </button>
      </div>

      <div className="al-mentor__preview-body">
        {block.kind === "retrieval-gate" ? (
          <RetrievalGate
            timing={block.timing}
            prompt={block.prompt}
            options={block.options}
            correctOptionId={block.correctOptionId}
            state={retrievalState}
            onStateChange={setRetrievalState}
          />
        ) : block.kind === "worked-example" ? (
          <WorkedExampleStepper
            title={block.title}
            language={block.language}
            code={block.code}
            steps={block.steps}
            stepIndex={workedStep}
            onStepChange={setWorkedStep}
          />
        ) : block.kind === "fault-sandbox" ? (
          <FaultSandbox
            runtime={block.runtime}
            scenarioTitle={block.scenarioTitle}
            brokenCode={block.brokenCode}
            hintLadder={block.hintLadder}
            assertionsDescription={block.assertionsDescription}
            referenceSolution={block.referenceSolution}
            runAssertions={(code) =>
              evaluateSandboxAssertions(
                block.runtime,
                code,
                block.brokenCode,
                block.assertions,
              )
            }
            state={sandboxState}
            onStateChange={setSandboxState}
          />
        ) : block.kind === "exercise-set" ? (
          <ExerciseSet
            title={block.title}
            exercises={exerciseProblems}
            runExercise={(exerciseId, code) => {
              const ex = block.exercises.find((e) => e.id === exerciseId);
              if (!ex) return Promise.resolve({ visible: [], hidden: [] });
              return evaluateExerciseAssertions(
                ex.runtime,
                code,
                ex.starterCode,
                ex.visibleTests,
                ex.hiddenTests,
              );
            }}
            state={exerciseState}
            onStateChange={setExerciseState}
          />
        ) : block.kind === "design-drill" ? (
          <DesignDrill
            title={block.title}
            scenario={block.scenario}
            estimator={block.estimator}
            decisionCards={block.decisionCards}
            state={designState}
            onStateChange={setDesignState}
          />
        ) : block.kind === "teach-back-challenge" ? (
          <div className="al-mentor__preview-teachback">
            <div className="al-mentor__preview-meta">Persona · {block.persona}</div>
            <p className="al-mentor__preview-text">
              <InlineFormattedText text={block.openingChallenge} />
            </p>
            <ul className="al-mentor__preview-list">
              {block.rubricKeyPoints.map((pt) => (
                <li key={pt}>{pt}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {canSave ? (
        <div className="al-mentor__preview-foot">
          Saves inline to <strong>{targetLessonTitle}</strong> and registers for
          Spaced Review &amp; Progress Backup.
        </div>
      ) : (
        <div className="al-mentor__preview-foot">
          Open a compiled lesson to save this exercise inline.
        </div>
      )}
    </div>
  );
}

/** Matches the breakpoint in course.css where the Mentor covers the lesson. */
const MENTOR_OVERLAY_QUERY = "(max-width: 1079px)";

export function MentorSidebar({
  activeProject = null,
  chapterReady = true,
}: {
  activeProject?: MilestoneProject | null;
  chapterReady?: boolean;
}) {
  const {
    manifest,
    state,
    activeNodeId,
    getNodeParams,
    getNodeParamSpecs,
    getSavedBonusBlocks,
    saveBonusBlock,
    updateLearnerProfile,
    mentorOpen,
    setMentorOpen,
    toggleMentor,
    pendingTutorPrompt,
    clearTutorPrompt,
  } = useCourseRuntime();

  const [stance, setStance] = useState<MentorStance>("explain");
  const coaching = useFlag("adaptive-mentor") === "on";
  const [question, setQuestion] = useState("");
  const [threads, setThreads] = useState<Record<string, MentorTurn[]>>({});
  const [busy, setBusy] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [conceptDraft, setConceptDraft] = useState("");
  const [misconceptionDraft, setMisconceptionDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const desktopRuntime = isDesktopRuntime();
  const [providerSummary, setProviderSummary] = useState("Checking AI provider…");
  const [lastReplyStatus, setLastReplyStatus] = useState("");
  useEffect(() => {
    if (!mentorOpen || !desktopRuntime) return;
    let cancelled = false;
    setLastReplyStatus("");
    getAiProviderAdapter().getStatus().then((status) => {
      if (cancelled) return;
      const label = formatActiveProviderLabel(status);
      setProviderSummary(`Configured: ${label}. If unavailable, replies use local lesson data.`);
    }, () => {
      if (!cancelled) setProviderSummary("Provider status unavailable. Local lesson help is available.");
    });
    return () => { cancelled = true; };
  }, [desktopRuntime, mentorOpen]);

  const threadKey = activeProject
    ? `project::${activeProject.id}`
    : activeNodeId || "course";

  const activeNodeParams = getNodeParams(activeNodeId);
  const activeNodeParamSpecs = getNodeParamSpecs(activeNodeId);

  const context = useMemo(
    () =>
      buildNodeTutorContext(
        manifest,
        activeNodeId,
        activeNodeParams,
        activeNodeParamSpecs,
        { state, activeProject },
      ),
    [
      activeNodeId,
      activeNodeParamSpecs,
      activeNodeParams,
      activeProject,
      manifest,
      state,
    ],
  );

  const citationById = useMemo(
    () => new Map(manifest.citations.map((c) => [c.id, c])),
    [manifest.citations],
  );

  const activeTurns = threads[threadKey] ?? [];
  const savedCount = activeNodeId ? getSavedBonusBlocks(activeNodeId).length : 0;
  const activeNode = manifest.nodes.find((n) => n.id === activeNodeId);
  const canSaveToLesson = Boolean(activeNode && chapterReady);

  // Global `M` hotkey toggles the persistent Mentor sidebar outside editable fields
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) {
        return;
      }
      if (isEditableTarget(event.target)) return;
      if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        toggleMentor();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleMentor]);

  // Esc closes the Mentor when it is being used or covers the lesson. Otherwise the
  // docked sidebar stays put and Esc belongs to whatever else is open.
  useEffect(() => {
    if (!mentorOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      const inMentor =
        event.target instanceof Node &&
        Boolean(asideRef.current?.contains(event.target));
      const isOverlay = window.matchMedia?.(MENTOR_OVERLAY_QUERY).matches ?? false;
      const otherDialogOpen = document.querySelector('[role="dialog"]') !== null;
      if (!inMentor && (!isOverlay || otherDialogOpen)) return;
      event.preventDefault();
      event.stopPropagation();
      setMentorOpen(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [mentorOpen, setMentorOpen]);

  // Honor prompt requests from ExerciseSet ("Generate 1 more variation")
  useEffect(() => {
    if (!pendingTutorPrompt) return;
    setMentorOpen(true);
    if (pendingTutorPrompt.stance) {
      setStance(pendingTutorPrompt.stance);
    }
    setQuestion(pendingTutorPrompt.prompt);
    clearTutorPrompt();
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [clearTutorPrompt, pendingTutorPrompt, setMentorOpen]);

  const submitQuestion = useCallback(
    async (rawQuestion: string, stanceOverride?: MentorStance) => {
      const q = rawQuestion.trim();
      const chosenStance = stanceOverride ?? stance;
      if (!q || busy) return;
      setBusy(true);
      setQuestion("");

      const historyForModel = activeTurns.map((t) => ({
        role: t.role,
        content: t.content,
      }));
      const userTurn: MentorTurn = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: "user",
        content: q,
        stance: chosenStance,
      };

      try {
        let response;
        if (desktopRuntime) {
          try {
            response = await getAiProviderAdapter().askNodeTutor({
              slug: context.slug,
              nodeId: context.nodeId,
              nodeTitle: context.nodeTitle,
              proseContext: context.proseContext,
              liveParams: context.liveParams,
              citations: context.citations,
              history: historyForModel,
              question: q,
              stance: chosenStance,
              codeBuffers: context.codeBuffers,
              projectMilestone: context.projectMilestone,
              learnerProfile: context.learnerProfile,
            });
            setLastReplyStatus(`Live AI · ${response.providerLabel}`);
          } catch {
            response = answerNodeQuestionLocally(context, q, chosenStance);
            setLastReplyStatus("AI provider did not respond. This reply uses local lesson data. The next request will retry.");
            response.providerLabel = `Local fallback · ${response.providerLabel}`;
          }
        } else {
          response = answerNodeQuestionLocally(context, q, chosenStance);
        }

        let validatedBlock: LessonBlock | undefined;
        let blockError = response.generatedBlockError;
        if (response.generatedBlock) {
          const check = validateBonusExerciseBlock(response.generatedBlock);
          if (check.ok) {
            validatedBlock = check.block;
          } else {
            blockError = check.error;
          }
        }

        const assistantTurn: MentorTurn = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "assistant",
          content: response.reply,
          stance: chosenStance,
          citedIds: response.citedIds,
          providerLabel: response.providerLabel,
          generatedBlock: validatedBlock,
          generatedBlockError: blockError,
        };

        setThreads((prev) => ({
          ...prev,
          [threadKey]: [...(prev[threadKey] ?? []), userTurn, assistantTurn],
        }));
      } finally {
        setBusy(false);
      }
    },
    [activeTurns, busy, context, desktopRuntime, stance, threadKey],
  );

  const handleSaveTurnBlock = (turnId: string, block: LessonBlock) => {
    if (!canSaveToLesson || !activeNodeId) return;
    const ok = saveBonusBlock(activeNodeId, block);
    if (!ok) return;
    setThreads((prev) => ({
      ...prev,
      [threadKey]: (prev[threadKey] ?? []).map((t) =>
        t.id === turnId ? { ...t, savedToNodeId: activeNodeId } : t,
      ),
    }));
  };

  const addMasteredConcept = () => {
    const trimmed = conceptDraft.trim();
    if (!trimmed) return;
    updateLearnerProfile((prev) =>
      prev.masteredConcepts.includes(trimmed)
        ? prev
        : { ...prev, masteredConcepts: [...prev.masteredConcepts, trimmed] },
    );
    setConceptDraft("");
  };

  const removeMasteredConcept = (concept: string) => {
    updateLearnerProfile((prev) => ({
      ...prev,
      masteredConcepts: prev.masteredConcepts.filter((c) => c !== concept),
    }));
  };

  const addMisconception = () => {
    const trimmed = misconceptionDraft.trim();
    if (!trimmed) return;
    updateLearnerProfile((prev) =>
      prev.misconceptions.includes(trimmed)
        ? prev
        : { ...prev, misconceptions: [...prev.misconceptions, trimmed] },
    );
    setMisconceptionDraft("");
  };

  const removeMisconception = (entry: string) => {
    updateLearnerProfile((prev) => ({
      ...prev,
      misconceptions: prev.misconceptions.filter((m) => m !== entry),
    }));
  };

  const setExplanationDepth = (depth: ExplanationDepth) => {
    updateLearnerProfile((prev) =>
      prev.explanationDepth === depth ? prev : { ...prev, explanationDepth: depth },
    );
  };

  if (!mentorOpen) return null;

  const activeStanceMeta =
    MENTOR_STANCES.find((s) => s.id === stance) ?? MENTOR_STANCES[1]!;
  const totalFailedAssertions = context.codeBuffers.reduce(
    (sum, buf) => sum + buf.failedAssertions.length,
    0,
  );
  const memoryCount =
    state.learnerProfile.masteredConcepts.length +
    state.learnerProfile.misconceptions.length;
  const paramEntries = Object.entries(context.liveParams);

  return (
    <>
      <button
        type="button"
        className="al-mentor__backdrop"
        aria-label="Close Mentor overlay"
        onClick={() => setMentorOpen(false)}
      />
      <aside
        ref={asideRef}
        className="al-mentor"
        aria-label="AI Book Mentor"
        data-testid="mentor-sidebar"
      >
        <header className="al-mentor__head">
          <div className="al-mentor__head-title">
            <div className="al-mentor__kicker-row">
              <span className="al-mentor__kicker">BOOK MENTOR</span>
              <kbd className="al-mentor__kbd">M</kbd>
            </div>
            <div className="al-mentor__node-title" title={context.nodeTitle}>
              {context.nodeTitle}
            </div>
          </div>
          <div className="al-mentor__head-actions">
            <button
              type="button"
              className="al-course-btn"
              data-active={memoryOpen ? "true" : "false"}
              aria-expanded={memoryOpen}
              onClick={() => setMemoryOpen((prev) => !prev)}
              data-testid="mentor-memory-toggle"
            >
              Memory{memoryCount > 0 ? ` · ${memoryCount}` : ""}
            </button>
            <button
              type="button"
              className="al-course-btn"
              aria-label="Close Mentor sidebar"
              onClick={() => setMentorOpen(false)}
            >
              Close
            </button>
          </div>
        </header>

        <div className="al-mentor__stance-hint" role="status">
          {desktopRuntime ? lastReplyStatus || providerSummary : "Local Mentor · Works offline using lesson content and practice results. No live AI."}
        </div>

        {/* 4 Pedagogical Stances */}
        <div className="al-mentor__stances" role="group" aria-label="Mentor stance">
          {MENTOR_STANCES.map((s) => (
            <button
              key={s.id}
              type="button"
              className="al-mentor__stance-btn"
              data-active={stance === s.id ? "true" : "false"}
              aria-pressed={stance === s.id}
              title={s.label}
              onClick={() => setStance(s.id)}
            >
              {s.shortLabel}
            </button>
          ))}
        </div>
        <div className="al-mentor__stance-hint">{activeStanceMeta.description}</div>

        {/* Live Context Bridge Strip */}
        <div className="al-mentor__context" data-testid="mentor-context-strip">
          <span className="al-tutor__context-pill">
            SOURCES {String(context.citations.length).padStart(2, "0")}
            {context.citations.some((c) => c.status === "tribal-override")
              ? " · OVR ACTIVE"
              : ""}
          </span>
          {context.codeBuffers.length > 0 ? (
            <span
              className="al-tutor__context-pill"
              data-tone={totalFailedAssertions > 0 ? "fail" : "ok"}
            >
              CODE {context.codeBuffers.length}
              {totalFailedAssertions > 0
                ? ` · ${totalFailedAssertions} FAIL`
                : ""}
            </span>
          ) : null}
          {context.projectMilestone ? (
            <span className="al-tutor__context-pill">
              MILESTONE · {context.projectMilestone.milestoneTitle}
            </span>
          ) : null}
          {paramEntries.slice(0, 4).map(([key, val]) => (
            <span key={key} className="al-tutor__context-pill">
              {key}={val}
            </span>
          ))}
          {savedCount > 0 ? (
            <span className="al-tutor__context-pill">
              AI PRACTICE {String(savedCount).padStart(2, "0")}
            </span>
          ) : null}
        </div>

        {/* Editable Cross-Chapter Mentor Memory (learnerProfile) */}
        {memoryOpen ? (
          <section
            className="al-mentor__memory"
            aria-label="Mentor Memory"
            data-testid="mentor-memory-panel"
          >
            {coaching && activeNode && !activeProject && chapterReady && <MentorInsights node={activeNode} />}
            <div className="al-mentor__memory-row">
              <span className="al-mentor__memory-label">EXPLANATION DEPTH</span>
              <div className="al-mentor__depth-group" role="group" aria-label="Explanation depth">
                {DEPTH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="al-mentor__depth-btn"
                    data-active={
                      state.learnerProfile.explanationDepth === opt.id
                        ? "true"
                        : "false"
                    }
                    aria-pressed={state.learnerProfile.explanationDepth === opt.id}
                    onClick={() => setExplanationDepth(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="al-mentor__memory-group">
              <span className="al-mentor__memory-label">MASTERED CONCEPTS</span>
              <div className="al-mentor__tags">
                {state.learnerProfile.masteredConcepts.length === 0 ? (
                  <span className="al-mentor__empty-note">None recorded yet</span>
                ) : (
                  state.learnerProfile.masteredConcepts.map((concept) => (
                    <span key={concept} className="al-mentor__tag">
                      <span>{concept}</span>
                      <button
                        type="button"
                        className="al-mentor__tag-rm"
                        aria-label={`Remove mastered concept ${concept}`}
                        onClick={() => removeMasteredConcept(concept)}
                      >
                        ×
                      </button>
                    </span>
                  ))
                )}
              </div>
              <form
                className="al-mentor__tag-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  addMasteredConcept();
                }}
              >
                <input
                  type="text"
                  className="al-mentor__tag-input"
                  aria-label="Add mastered concept"
                  placeholder="Add mastered concept…"
                  value={conceptDraft}
                  onChange={(e) => setConceptDraft(e.target.value)}
                />
                <button type="submit" className="al-course-btn">
                  Add
                </button>
              </form>
            </div>

            <div className="al-mentor__memory-group">
              <span className="al-mentor__memory-label">
                RECURRING MISCONCEPTIONS
              </span>
              <div className="al-mentor__tags">
                {state.learnerProfile.misconceptions.length === 0 ? (
                  <span className="al-mentor__empty-note">None recorded yet</span>
                ) : (
                  state.learnerProfile.misconceptions.map((entry) => (
                    <span
                      key={entry}
                      className="al-mentor__tag"
                      data-tone="warn"
                    >
                      <span>{entry}</span>
                      <button
                        type="button"
                        className="al-mentor__tag-rm"
                        aria-label={`Remove misconception ${entry}`}
                        onClick={() => removeMisconception(entry)}
                      >
                        ×
                      </button>
                    </span>
                  ))
                )}
              </div>
              <form
                className="al-mentor__tag-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  addMisconception();
                }}
              >
                <input
                  type="text"
                  className="al-mentor__tag-input"
                  aria-label="Add recurring misconception"
                  placeholder="Add misconception to watch…"
                  value={misconceptionDraft}
                  onChange={(e) => setMisconceptionDraft(e.target.value)}
                />
                <button type="submit" className="al-course-btn">
                  Add
                </button>
              </form>
            </div>
          </section>
        ) : null}

        {/* Conversation Feed & Contextual Quick Actions */}
        <div className="al-mentor__body">
          {coaching && !memoryOpen && !activeProject && activeNode && chapterReady && (
            <details className="al-mentor-insights" key={activeNodeId}>
              <summary>Learning signals &amp; suggestions</summary>
              <MentorInsights node={activeNode} />
            </details>
          )}
          <div className="al-mentor__suggestions">
            {stance === "explain" ? (
              <>
                <button
                  type="button"
                  className="al-course-btn"
                  disabled={busy}
                  onClick={() =>
                    void submitQuestion(
                      "What is the authoritative rule here and are there any tribal overrides?",
                      "explain",
                    )
                  }
                >
                  Check source overrides
                </button>
                {paramEntries.length > 0 ? (
                  <button
                    type="button"
                    className="al-course-btn"
                    disabled={busy}
                    onClick={() =>
                      void submitQuestion(
                        "Explain what my current simulation parameter values mean.",
                        "explain",
                      )
                    }
                  >
                    Explain live sim state
                  </button>
                ) : null}
              </>
            ) : null}

            {stance === "socratic" ? (
              <button
                type="button"
                className="al-course-btn"
                disabled={busy}
                onClick={() =>
                  void submitQuestion(
                    totalFailedAssertions > 0
                      ? "Guide me with a Socratic question toward fixing my failing assertion."
                      : "Quiz me with a Socratic question on the core invariant here.",
                    "socratic",
                  )
                }
              >
                {totalFailedAssertions > 0
                  ? "Hint on failing assertion"
                  : "Socratic check"}
              </button>
            ) : null}

            {stance === "review" ? (
              <button
                type="button"
                className="al-course-btn"
                disabled={busy}
                onClick={() =>
                  void submitQuestion(
                    context.projectMilestone
                      ? `Review my current progress and test status on milestone "${context.projectMilestone.milestoneTitle}".`
                      : "Review my current code buffer and failing assertions.",
                    "review",
                  )
                }
              >
                {context.projectMilestone
                  ? "Review active milestone"
                  : "Review my code buffer"}
              </button>
            ) : null}

            {stance === "generate-exercise" ? (
              <>
                <button
                  type="button"
                  className="al-course-btn"
                  disabled={busy}
                  onClick={() =>
                    void submitQuestion(
                      "Generate an edge-case retrieval check grounded in this lesson.",
                      "generate-exercise",
                    )
                  }
                >
                  Edge-case check
                </button>
                <button
                  type="button"
                  className="al-course-btn"
                  disabled={busy}
                  onClick={() =>
                    void submitQuestion(
                      "Generate a coding exercise variation with starter code and boundary assertions.",
                      "generate-exercise",
                    )
                  }
                >
                  Coding variation
                </button>
                <button
                  type="button"
                  className="al-course-btn"
                  disabled={busy}
                  onClick={() =>
                    void submitQuestion(
                      "Generate a step-by-step worked trace for the boundary case.",
                      "generate-exercise",
                    )
                  }
                >
                  Worked trace
                </button>
              </>
            ) : null}
          </div>

          {activeTurns.length === 0 ? (
            <div className="al-mentor__empty">
              <p>
                Connected to live prose, provenance, simulation parameters, code
                buffers, and your cross-chapter Mentor Memory.
              </p>
              <p>
                Switch to <strong>Exercise</strong> stance to synthesize new
                practice blocks and save them directly into this lesson.
              </p>
            </div>
          ) : (
            <ol className="al-teachback__turns al-mentor__turns">
              {activeTurns.map((turn) => (
                <li
                  key={turn.id}
                  className="al-teachback__turn"
                  data-role={turn.role}
                >
                  <div className="al-teachback__turn-meta">
                    <span>
                      {turn.role === "assistant" ? "Book Mentor" : "You"}
                      {turn.stance ? ` · ${turn.stance}` : ""}
                    </span>
                    {turn.providerLabel ? (
                      <span className="al-teachback__turn-provider">
                        {turn.providerLabel}
                      </span>
                    ) : null}
                  </div>
                  <div className="al-teachback__turn-body">
                    <InlineFormattedText text={turn.content} blockifyCode />
                  </div>
                  {turn.citedIds && turn.citedIds.length > 0 ? (
                    <div className="al-tutor__cites">
                      {turn.citedIds.map((cid) => {
                        const cit = citationById.get(cid);
                        if (!cit) return null;
                        return (
                          <span
                            key={cid}
                            className="al-tutor__cite-tag"
                            data-status={cit.status}
                          >
                            {cit.status === "tribal-override"
                              ? "[OVR] "
                              : cit.status === "superseded-by-newer"
                                ? "[STALE] "
                                : ""}
                            {cit.sourceType.toUpperCase()} /{" "}
                            {cit.timestamp.slice(0, 10)}
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                  {turn.generatedBlockError ? (
                    <div className="al-mentor__block-error" role="alert">
                      {turn.generatedBlockError}
                    </div>
                  ) : null}
                  {turn.generatedBlock ? (
                    <BonusBlockPreview
                      block={turn.generatedBlock}
                      saved={Boolean(turn.savedToNodeId)}
                      targetLessonTitle={activeNode?.title ?? context.nodeTitle}
                      canSave={canSaveToLesson}
                      onSave={() =>
                        handleSaveTurnBlock(turn.id, turn.generatedBlock!)
                      }
                    />
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* Sticky Composer */}
        <form
          className="al-mentor__composer"
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(question);
          }}
        >
          <textarea
            ref={inputRef}
            className="al-mentor__input"
            aria-label="Ask the Book Mentor"
            rows={2}
            placeholder={activeStanceMeta.placeholder}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submitQuestion(question);
              }
            }}
          />
          <div className="al-mentor__composer-foot">
            <span className="al-mentor__composer-hint">
              Depth: {state.learnerProfile.explanationDepth}
            </span>
            <button
              type="submit"
              className="al-course-btn al-course-btn--primary"
              disabled={busy || !question.trim()}
            >
              {busy
                ? "Thinking…"
                : stance === "generate-exercise"
                  ? "Generate Exercise"
                  : "Ask Mentor"}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
