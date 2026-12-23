import React, { useEffect, useMemo, useState } from "react";
import {
  InlineFormattedText,
  RetrievalGate,
  type RetrievalGateState,
} from "@atelier/ui-primitives";
import { STUDIO_META } from "../../intake/studios";
import { useDesignSystem } from "../../design-system";
import {
  formatRouteHref,
  getAiProviderAdapter,
  getCurrentSearchParams,
  isAuthoringEnabled,
  isDesktopRuntime,
  isStaticSiteMode,
  runCourseFreshnessCheck,
} from "../../platform";
import { startBackgroundCompile } from "../../runtime/compileManager";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import {
  buildIncrementalRecompileCommand,
  type CourseFreshnessReport,
} from "../../runtime/freshness";
import {
  extractRecallChallenge,
  formatReviewCountdown,
  isReviewDue,
} from "../../runtime/spacedReview";
import { getCachedStaticCatalog } from "../../runtime/staticCatalog";
import { ExportStaticSiteModal } from "../export/ExportStaticSiteModal";
import { answerNodeQuestionLocally, buildNodeTutorContext } from "./nodeTutor";

interface TutorTurn {
  role: "user" | "assistant";
  content: string;
  citedIds?: string[];
  providerLabel?: string;
}

function formatSessionClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** What differs in the toolbar when the open manifest is one chapter of a book. */
export interface BookToolbarActions {
  /** False on projects and the book map, where chapter-scoped controls do not apply. */
  lessonOpen: boolean;
  /** Replaces the chapter mastery count on the book map. */
  bookProgress?: { mastered: number; total: number };
  /** Planned chapters have no prose, sources, or simulations to act on yet. */
  chapterReady: boolean;
  lessonTitles: ReadonlyMap<string, string>;
  recompileCommand: string;
  recompileChapter: () => void;
  projects?: {
    completed: number;
    total: number;
    hubOpen: boolean;
    onToggleHub: () => void;
  };
}

export function CourseToolbar({
  navigate,
  book,
}: {
  navigate: (path: string) => void;
  book?: BookToolbarActions;
}) {
  const { design, setDesign } = useDesignSystem();
  const {
    manifest,
    calibration,
    state,
    visibleNodes,
    availableDays,
    activeDayFilter,
    setActiveDayFilter,
    prunedCount,
    activeNodeId,
    activeView,
    setActiveNodeId,
    setActiveView,
    getNodeParams,
    getNodeParamSpecs,
    getNodeMastery,
    calibrationOpen,
    setCalibrationOpen,
    setShowPrunedNodes,
    suggestion,
    signalActivity,
    acceptSuggestion,
    dismissSuggestion,
    reviewQueue,
    dueReviewCount,
    recordReviewOutcome,
    pendingTutorPrompt,
    clearTutorPrompt,
  } = useCourseRuntime();

  const [openDrawer, setOpenDrawer] = useState<
    "none" | "dag" | "review" | "tutor" | "freshness"
  >("none");
  const [freshnessReport, setFreshnessReport] =
    useState<CourseFreshnessReport | null>(null);
  const [freshnessBusy, setFreshnessBusy] = useState(false);
  const [recompileCopied, setRecompileCopied] = useState(false);
  const [activeReviewNodeId, setActiveReviewNodeId] = useState<string | null>(null);
  const [reviewGateState, setReviewGateState] = useState<RetrievalGateState>({
    selectedId: null,
    attempts: 0,
    revealed: false,
  });
  const [reviewRubricDraft, setReviewRubricDraft] = useState("");
  const [reviewRubricRevealed, setReviewRubricRevealed] = useState(false);
  const [sessionRunning, setSessionRunning] = useState(false);
  const [sessionElapsedSec, setSessionElapsedSec] = useState(0);
  const [tutorQuestion, setTutorQuestion] = useState("");
  const [tutorThreads, setTutorThreads] = useState<Record<string, TutorTurn[]>>(
    {},
  );
  const [tutorBusy, setTutorBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const desktopRuntime = isDesktopRuntime();
  const staticSite = isStaticSiteMode();
  const staticCatalog = staticSite ? getCachedStaticCatalog() : null;
  const isStandaloneStaticExport = Boolean(
    staticSite && staticCatalog && staticCatalog.courses.length === 1,
  );

  // Open the Tutor drawer pre-filled when an ExerciseSet requests a bonus variation
  useEffect(() => {
    if (!pendingTutorPrompt) return;
    setOpenDrawer("tutor");
    setTutorQuestion(pendingTutorPrompt);
    clearTutorPrompt();
  }, [clearTutorPrompt, pendingTutorPrompt]);

  // Unobtrusive 1-second session pacing clock
  useEffect(() => {
    if (!sessionRunning) return;
    const id = window.setInterval(() => {
      setSessionElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [sessionRunning]);

  const dailyBudgetMinutes = manifest.request.timeBudget.minutesPerDay;
  const sessionBudgetReached = sessionElapsedSec >= dailyBudgetMinutes * 60;

  const activeNodeParams = getNodeParams(activeNodeId);
  const activeNodeParamSpecs = getNodeParamSpecs(activeNodeId);
  const tutorContext = useMemo(
    () =>
      buildNodeTutorContext(
        manifest,
        activeNodeId,
        activeNodeParams,
        activeNodeParamSpecs,
      ),
    [activeNodeId, activeNodeParamSpecs, activeNodeParams, manifest],
  );
  const citationById = useMemo(
    () => new Map(manifest.citations.map((c) => [c.id, c])),
    [manifest.citations],
  );
  const activeTutorTurns = tutorThreads[activeNodeId] ?? [];

  const submitTutorQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || tutorBusy) return;
    setTutorBusy(true);
    setTutorQuestion("");
    const historyForModel = activeTutorTurns.map((t) => ({
      role: t.role,
      content: t.content,
    }));
    const userTurn: TutorTurn = { role: "user", content: q };

    try {
      let response;
      if (desktopRuntime) {
        try {
          response = await getAiProviderAdapter().askNodeTutor({
            slug: tutorContext.slug,
            nodeId: tutorContext.nodeId,
            nodeTitle: tutorContext.nodeTitle,
            proseContext: tutorContext.proseContext,
            liveParams: tutorContext.liveParams,
            citations: tutorContext.citations,
            history: historyForModel,
            question: q,
          });
        } catch {
          response = answerNodeQuestionLocally(tutorContext, q);
        }
      } else {
        response = answerNodeQuestionLocally(tutorContext, q);
      }

      const assistantTurn: TutorTurn = {
        role: "assistant",
        content: response.reply,
        citedIds: response.citedIds,
        providerLabel: response.providerLabel,
      };
      setTutorThreads((prev) => ({
        ...prev,
        [activeNodeId]: [...(prev[activeNodeId] ?? []), userTurn, assistantTurn],
      }));
    } finally {
      setTutorBusy(false);
    }
  };

  // Auto-open active recall review when navigated from Home "Due Today" (?review=<nodeId>)
  useEffect(() => {
    const requestedNodeId = getCurrentSearchParams().get("review");
    if (!requestedNodeId) return;
    const exists = manifest.nodes.some((n) => n.id === requestedNodeId);
    if (!exists) return;
    setActiveNodeId(requestedNodeId);
    setOpenDrawer("review");
    setActiveReviewNodeId(requestedNodeId);
    setReviewGateState({ selectedId: null, attempts: 0, revealed: false });
    setReviewRubricDraft("");
    setReviewRubricRevealed(false);
  }, [manifest.nodes, setActiveNodeId]);

  const activeRecallChallenge = useMemo(
    () =>
      activeReviewNodeId
        ? extractRecallChallenge(manifest, activeReviewNodeId)
        : null,
    [activeReviewNodeId, manifest],
  );

  const openRecallChallenge = (nodeId: string) => {
    if (activeReviewNodeId === nodeId) {
      setActiveReviewNodeId(null);
      return;
    }
    setActiveReviewNodeId(nodeId);
    setReviewGateState({ selectedId: null, attempts: 0, revealed: false });
    setReviewRubricDraft("");
    setReviewRubricRevealed(false);
  };

  const commitReviewOutcome = (nodeId: string, outcome: "pass" | "reinforce") => {
    recordReviewOutcome(nodeId, outcome);
    if (activeReviewNodeId === nodeId) {
      setActiveReviewNodeId(null);
    }
  };

  const nodeTitleById = useMemo(
    () =>
      new Map([
        ...(book?.lessonTitles ?? []),
        ...manifest.nodes.map((n) => [n.id, n.title] as const),
      ]),
    [book?.lessonTitles, manifest.nodes],
  );
  const recompileCommand = (nodeIds: string[]) =>
    book?.recompileCommand ??
    buildIncrementalRecompileCommand(manifest.request.slug, nodeIds);
  const lessonOpen = book?.lessonOpen ?? true;
  const hasLessonContent = lessonOpen && (book?.chapterReady ?? true);

  const masteredCount = useMemo(
    () =>
      visibleNodes.filter((n) => {
        const s = getNodeMastery(n.id);
        return s === "mastered" || s === "pre-mastered";
      }).length,
    [getNodeMastery, visibleNodes],
  );

  const toggleDagDrawer = () => {
    setOpenDrawer((prev) => {
      const next = prev === "dag" ? "none" : "dag";
      if (next === "dag") {
        signalActivity("dag-map");
      }
      return next;
    });
  };

  const toggleReviewDrawer = () => {
    setOpenDrawer((prev) => (prev === "review" ? "none" : "review"));
  };

  const toggleTutorDrawer = () => {
    setOpenDrawer((prev) => (prev === "tutor" ? "none" : "tutor"));
  };

  const runFreshnessScan = async () => {
    setFreshnessBusy(true);
    try {
      const report = await runCourseFreshnessCheck(manifest);
      setFreshnessReport(report);
    } finally {
      setFreshnessBusy(false);
    }
  };

  const toggleFreshnessDrawer = () => {
    setOpenDrawer((prev) => {
      const next = prev === "freshness" ? "none" : "freshness";
      if (next === "freshness" && !freshnessReport) {
        void runFreshnessScan();
      }
      return next;
    });
  };

  const copyRecompileCommand = (nodeIds: string[] = []) => {
    const cmd = recompileCommand(nodeIds);
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(cmd);
    }
    setRecompileCopied(true);
    window.setTimeout(() => setRecompileCopied(false), 1800);
  };

  const authoringEnabled = isAuthoringEnabled();

  const visibleMinutes = useMemo(
    () => visibleNodes.reduce((sum, n) => sum + n.estimatedMinutes, 0),
    [visibleNodes],
  );

  return (
    <div className="al-course-bar" data-testid="course-toolbar">
      <div className="al-course-bar__row">
        <div className="al-course-bar__group">
          {!isStandaloneStaticExport ? (
            <a
              href={formatRouteHref("/")}
              className="al-course-btn"
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
            >
              {staticSite && staticCatalog && staticCatalog.courses.length > 1
                ? "← Academy"
                : "← Courses"}
            </a>
          ) : null}

          <span className="al-course-bar__metric">
            MASTERY{" "}
            {String(book?.bookProgress?.mastered ?? masteredCount).padStart(2, "0")}/
            {String(book?.bookProgress?.total ?? visibleNodes.length).padStart(2, "0")}
          </span>

          {availableDays.length > 1 && lessonOpen ? (
            <div
              className="al-day-switcher"
              role="group"
              aria-label="Daily session filter"
              data-testid="daily-session-filter"
            >
              <button
                type="button"
                className="al-day-switcher__btn"
                data-active={activeDayFilter === null ? "true" : "false"}
                onClick={() => setActiveDayFilter(null)}
              >
                All
              </button>
              {availableDays.map((day) => (
                <button
                  key={day}
                  type="button"
                  className="al-day-switcher__btn"
                  data-active={activeDayFilter === day ? "true" : "false"}
                  onClick={() => setActiveDayFilter(day)}
                >
                  D{day}
                </button>
              ))}
              {activeDayFilter !== null ? (
                <span className="al-day-switcher__min">
                  {visibleMinutes}m
                </span>
              ) : null}
            </div>
          ) : null}

          <div
            className="al-session-timer"
            data-running={sessionRunning ? "true" : "false"}
            data-complete={sessionBudgetReached ? "true" : "false"}
            data-testid="session-timer"
          >
            <button
              type="button"
              className="al-session-timer__btn"
              aria-pressed={sessionRunning}
              title={
                sessionRunning
                  ? "Pause daily study timer"
                  : "Start daily study timer"
              }
              onClick={() => setSessionRunning((prev) => !prev)}
            >
              <span>{sessionRunning ? "❚❚" : "▶"}</span>
              <span>
                {formatSessionClock(sessionElapsedSec)} / {dailyBudgetMinutes}m
              </span>
            </button>
            {sessionElapsedSec > 0 ? (
              <button
                type="button"
                className="al-session-timer__reset"
                aria-label="Reset study timer"
                onClick={() => {
                  setSessionRunning(false);
                  setSessionElapsedSec(0);
                }}
              >
                ↺
              </button>
            ) : null}
          </div>
        </div>

        <div className="al-course-bar__group">
          {manifest.calibrationQuestions.length > 0 && lessonOpen ? (
            <button
              type="button"
              className="al-course-btn"
              data-active={calibrationOpen ? "true" : "false"}
              onClick={() => setCalibrationOpen(!calibrationOpen)}
            >
              {calibration.completed ? "Calibration ✓" : "Calibration"}
            </button>
          ) : null}

          {prunedCount > 0 && lessonOpen ? (
            <label className="al-course-toggle">
              <input
                type="checkbox"
                checked={state.showPrunedNodes}
                onChange={(e) => setShowPrunedNodes(e.target.checked)}
              />
              <span>
                Optional pruned ({prunedCount})
              </span>
            </label>
          ) : null}

          {design !== "spatial" ? (
            <button
              type="button"
              className="al-course-btn"
              data-active={openDrawer === "dag" ? "true" : "false"}
              aria-expanded={openDrawer === "dag"}
              onClick={toggleDagDrawer}
            >
              Prerequisite Map
            </button>
          ) : null}

          <button
            type="button"
            className="al-course-btn"
            data-active={openDrawer === "review" ? "true" : "false"}
            aria-expanded={openDrawer === "review"}
            onClick={toggleReviewDrawer}
          >
            Spaced Review ({reviewQueue.length}
            {dueReviewCount > 0 ? ` · ${dueReviewCount} due` : ""})
          </button>

          {hasLessonContent ? (
            <button
              type="button"
              className="al-course-btn"
              data-active={openDrawer === "tutor" ? "true" : "false"}
              aria-expanded={openDrawer === "tutor"}
              onClick={toggleTutorDrawer}
            >
              Ask Tutor
            </button>
          ) : null}

          {authoringEnabled && hasLessonContent ? (
            <button
              type="button"
              className="al-course-btn"
              data-active={openDrawer === "freshness" ? "true" : "false"}
              aria-expanded={openDrawer === "freshness"}
              onClick={toggleFreshnessDrawer}
            >
              Freshness
              {freshnessReport && freshnessReport.driftedCount > 0
                ? ` (${freshnessReport.driftedCount})`
                : ""}
            </button>
          ) : null}

          {!book ? (
            <button
              type="button"
              className="al-course-btn"
              data-active={activeView === "capstone" ? "true" : "false"}
              onClick={() =>
                setActiveView(activeView === "capstone" ? "nodes" : "capstone")
              }
            >
              Capstone Rubric
            </button>
          ) : book.projects ? (
            <button
              type="button"
              className="al-course-btn"
              data-active={book.projects.hubOpen ? "true" : "false"}
              aria-pressed={book.projects.hubOpen}
              onClick={book.projects.onToggleHub}
            >
              Projects ({book.projects.completed}/{book.projects.total})
            </button>
          ) : null}

          {desktopRuntime && !book ? (
            <button
              type="button"
              className="al-course-btn"
              onClick={() => setExportOpen(true)}
            >
              Export Static Site
            </button>
          ) : null}
        </div>
      </div>

      {/* Auto-Adapt Contextual Suggestion Banner */}
      {suggestion ? (
        <div
          className="al-adapt-banner"
          role="status"
          aria-live="polite"
          data-testid="auto-adapt-banner"
        >
          <div className="al-adapt-banner__text">
            <span className="al-adapt-banner__kicker">AUTO-ADAPT STUDIO</span>
            <span>{suggestion.reason}</span>
          </div>
          <div className="al-adapt-banner__actions">
            <button
              type="button"
              className="al-course-btn al-course-btn--primary"
              onClick={acceptSuggestion}
            >
              Jump to {STUDIO_META[suggestion.targetStudio].label}
            </button>
            <button
              type="button"
              className="al-course-btn"
              onClick={dismissSuggestion}
            >
              Stay here
            </button>
          </div>
        </div>
      ) : null}

      {/* Prerequisite DAG Map Drawer */}
      {openDrawer === "dag" ? (
        <section
          className="al-course-drawer"
          aria-label="Full Prerequisite Map"
          data-testid="dag-map-drawer"
        >
          <div className="al-course-drawer__head">
            <div>
              <span className="al-course-drawer__kicker">CONCEPT DAG · PREREQUISITES</span>
              <p className="al-course-drawer__sub">
                {visibleNodes.length} active nodes ·{" "}
                {manifest.request.timeBudget.days}d ×{" "}
                {manifest.request.timeBudget.minutesPerDay}m budget
              </p>
            </div>
            <div className="al-course-bar__group">
              {manifest.request.allowDynamicStudioSwitch && design !== "spatial" ? (
                <button
                  type="button"
                  className="al-course-btn al-course-btn--primary"
                  onClick={() => {
                    setDesign("spatial");
                    setOpenDrawer("none");
                  }}
                >
                  Open in Spatial Studio
                </button>
              ) : null}
              <button
                type="button"
                className="al-course-btn"
                onClick={() => setOpenDrawer("none")}
              >
                Close
              </button>
            </div>
          </div>

          <ol className="al-dag-list">
            {manifest.nodes.map((node, idx) => {
              const status = getNodeMastery(node.id);
              const hiddenByBudget =
                node.prunedByTimeBudget && !state.showPrunedNodes;
              return (
                <li
                  key={node.id}
                  className="al-dag-item"
                  data-active={node.id === activeNodeId ? "true" : "false"}
                  data-pruned={node.prunedByTimeBudget ? "true" : "false"}
                >
                  <button
                    type="button"
                    className="al-dag-item__btn"
                    onClick={() => {
                      if (hiddenByBudget) setShowPrunedNodes(true);
                      setActiveNodeId(node.id);
                      setOpenDrawer("none");
                    }}
                  >
                    <span className="al-dag-item__code">
                      N-{String(idx + 1).padStart(2, "0")} · D{node.dayIndex}
                    </span>
                    <span className="al-dag-item__title">{node.title}</span>
                    <span className="al-dag-item__meta">
                      {node.prerequisites.length > 0
                        ? `Requires: ${node.prerequisites
                            .map((p) => nodeTitleById.get(p) ?? p)
                            .join(", ")}`
                        : "Root node"}
                    </span>
                    {node.prunedByTimeBudget ? (
                      <span className="al-dag-item__prune">
                        Optional ({node.pruneReason ?? "pruned by time budget"})
                      </span>
                    ) : null}
                  </button>
                  <span className="al-mastery-pill" data-status={status}>
                    {status}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {/* 3 / 7 / 21-Day Spaced Review Queue Drawer */}
      {openDrawer === "review" ? (
        <section
          className="al-course-drawer"
          aria-label="Spaced Review Queue"
          data-testid="spaced-review-drawer"
        >
          <div className="al-course-drawer__head">
            <div>
              <span className="al-course-drawer__kicker">
                3 / 7 / 21-DAY SPACED REVIEW QUEUE
              </span>
              <p className="al-course-drawer__sub">
                Mastered and pre-mastered nodes schedule automatic retrieval checks at
                3, 7, and 21 days.
              </p>
            </div>
            <button
              type="button"
              className="al-course-btn"
              onClick={() => setOpenDrawer("none")}
            >
              Close
            </button>
          </div>

          {reviewQueue.length === 0 ? (
            <p className="al-course-drawer__empty">
              Complete a node’s retrieval gate, fault sandbox, or calibration question
              to enqueue your first 3-day spaced review.
            </p>
          ) : (
            <ul className="al-review-list">
              {reviewQueue.map((item) => {
                const title = nodeTitleById.get(item.nodeId) ?? item.nodeId;
                const due = isReviewDue(item);
                const countdown = formatReviewCountdown(item);
                const isChallenging = activeReviewNodeId === item.nodeId;
                const hasChallenge =
                  item.stage < 3 &&
                  extractRecallChallenge(manifest, item.nodeId) !== null;
                const choiceAnsweredCorrect =
                  isChallenging &&
                  activeRecallChallenge?.kind === "choice" &&
                  reviewGateState.selectedId ===
                    activeRecallChallenge.correctOptionId;
                const choiceMissedFirstTry =
                  isChallenging &&
                  activeRecallChallenge?.kind === "choice" &&
                  reviewGateState.attempts > 0 &&
                  !choiceAnsweredCorrect;

                return (
                  <li
                    key={item.nodeId}
                    className="al-review-item"
                    data-due={due ? "true" : "false"}
                    data-expanded={isChallenging ? "true" : "false"}
                  >
                    <div className="al-review-item__row">
                      <div className="al-review-item__info">
                        <button
                          type="button"
                          className="al-review-item__link"
                          onClick={() => {
                            setActiveNodeId(item.nodeId);
                            setOpenDrawer("none");
                          }}
                        >
                          {title}
                        </button>
                        <span className="al-review-item__schedule">
                          {countdown} · Stage {item.stage}/3
                          {item.nextReviewAt
                            ? ` · Next ${item.nextReviewAt.slice(0, 10)}`
                            : ""}
                        </span>
                      </div>

                      {item.stage < 3 ? (
                        <div className="al-course-bar__group">
                          {hasChallenge ? (
                            <button
                              type="button"
                              className="al-course-btn al-course-btn--primary"
                              data-active={isChallenging ? "true" : "false"}
                              onClick={() => openRecallChallenge(item.nodeId)}
                            >
                              {isChallenging ? "Hide Check" : "Recall Check"}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className={
                              hasChallenge
                                ? "al-course-btn"
                                : "al-course-btn al-course-btn--primary"
                            }
                            onClick={() =>
                              commitReviewOutcome(item.nodeId, "pass")
                            }
                          >
                            Recalled (+next cycle)
                          </button>
                          <button
                            type="button"
                            className="al-course-btn"
                            onClick={() =>
                              commitReviewOutcome(item.nodeId, "reinforce")
                            }
                          >
                            Reinforce (3d)
                          </button>
                        </div>
                      ) : (
                        <span className="al-mastery-pill" data-status="mastered">
                          Graduated
                        </span>
                      )}
                    </div>

                    {isChallenging && activeRecallChallenge ? (
                      <div
                        className="al-review-challenge"
                        data-testid="spaced-review-challenge"
                      >
                        <div className="al-review-challenge__head">
                          <span className="al-course-drawer__kicker">
                            {activeRecallChallenge.sourceLabel}
                          </span>
                        </div>
                        {activeRecallChallenge.kind === "choice" ? (
                          <>
                            <RetrievalGate
                              timing="interleaved-check"
                              prompt={activeRecallChallenge.prompt}
                              options={activeRecallChallenge.options}
                              correctOptionId={
                                activeRecallChallenge.correctOptionId
                              }
                              state={reviewGateState}
                              onStateChange={setReviewGateState}
                            />
                            {reviewGateState.attempts > 0 ? (
                              <div className="al-review-challenge__foot">
                                <span className="al-review-item__schedule">
                                  {choiceAnsweredCorrect &&
                                  reviewGateState.attempts === 1
                                    ? "First-try recall verified — advance to the next spaced interval."
                                    : choiceMissedFirstTry
                                      ? "Missed recall — recommend Reinforce (3d) to re-anchor this concept."
                                      : "Recovered after retry — log your recall outcome."}
                                </span>
                                <div className="al-course-bar__group">
                                  <button
                                    type="button"
                                    className={
                                      choiceAnsweredCorrect &&
                                      reviewGateState.attempts === 1
                                        ? "al-course-btn al-course-btn--primary"
                                        : "al-course-btn"
                                    }
                                    onClick={() =>
                                      commitReviewOutcome(item.nodeId, "pass")
                                    }
                                  >
                                    Advance Schedule
                                  </button>
                                  <button
                                    type="button"
                                    className={
                                      choiceMissedFirstTry
                                        ? "al-course-btn al-course-btn--primary"
                                        : "al-course-btn"
                                    }
                                    onClick={() =>
                                      commitReviewOutcome(
                                        item.nodeId,
                                        "reinforce",
                                      )
                                    }
                                  >
                                    Reset to 3d
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <div className="al-review-challenge__rubric">
                            <p className="al-review-challenge__prompt">
                              <InlineFormattedText
                                text={activeRecallChallenge.prompt}
                              />
                            </p>
                            <textarea
                              aria-label="Active recall notes"
                              className="al-feynman__probe-input"
                              rows={3}
                              placeholder="Recall the core mechanism and edge cases from memory before revealing checkpoints…"
                              value={reviewRubricDraft}
                              onChange={(e) =>
                                setReviewRubricDraft(e.target.value)
                              }
                            />
                            <div className="al-review-challenge__foot">
                              <button
                                type="button"
                                className="al-course-btn"
                                onClick={() =>
                                  setReviewRubricRevealed((prev) => !prev)
                                }
                              >
                                {reviewRubricRevealed
                                  ? "Hide Checkpoints"
                                  : "Reveal Checkpoints"}
                              </button>
                              {reviewRubricRevealed ? (
                                <div className="al-course-bar__group">
                                  <button
                                    type="button"
                                    className="al-course-btn al-course-btn--primary"
                                    onClick={() =>
                                      commitReviewOutcome(item.nodeId, "pass")
                                    }
                                  >
                                    Advance Schedule
                                  </button>
                                  <button
                                    type="button"
                                    className="al-course-btn"
                                    onClick={() =>
                                      commitReviewOutcome(
                                        item.nodeId,
                                        "reinforce",
                                      )
                                    }
                                  >
                                    Reset to 3d
                                  </button>
                                </div>
                              ) : null}
                            </div>
                            {reviewRubricRevealed ? (
                              <ul className="al-review-challenge__points">
                                {activeRecallChallenge.checkpoints.map(
                                  (point) => (
                                    <li key={point}>
                                      <InlineFormattedText text={point} />
                                    </li>
                                  ),
                                )}
                              </ul>
                            ) : null}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {/* Citation-Grounded "Ask About This Node" Tutor Drawer */}
      {openDrawer === "tutor" && hasLessonContent ? (
        <section
          className="al-course-drawer al-tutor"
          aria-label="Citation-Grounded Node Tutor"
          data-testid="node-tutor-drawer"
        >
          <div className="al-course-drawer__head">
            <div>
              <span className="al-course-drawer__kicker">
                CITATION-GROUNDED TUTOR · {tutorContext.nodeTitle}
              </span>
              <p className="al-course-drawer__sub">
                Grounded in this node&apos;s prose, live simulation parameters,
                and authoritative / tribal-override provenance.
              </p>
            </div>
            <button
              type="button"
              className="al-course-btn"
              onClick={() => setOpenDrawer("none")}
            >
              Close
            </button>
          </div>

          <div className="al-tutor__context-strip">
            <span className="al-tutor__context-pill">
              SOURCES {String(tutorContext.citations.length).padStart(2, "0")}
              {tutorContext.citations.some((c) => c.status === "tribal-override")
                ? " · OVR ACTIVE"
                : ""}
            </span>
            {Object.entries(tutorContext.liveParams).map(([key, val]) => (
              <span key={key} className="al-tutor__context-pill">
                {key}={val}
              </span>
            ))}
          </div>

          <div className="al-tutor__suggestions">
            <button
              type="button"
              className="al-course-btn"
              disabled={tutorBusy}
              onClick={() =>
                void submitTutorQuestion(
                  "What is the authoritative rule here and are there any tribal overrides?",
                )
              }
            >
              Check source overrides
            </button>
            {Object.keys(tutorContext.liveParams).length > 0 ? (
              <button
                type="button"
                className="al-course-btn"
                disabled={tutorBusy}
                onClick={() =>
                  void submitTutorQuestion(
                    "Explain what my current simulation parameter values mean.",
                  )
                }
              >
                Explain live sim state
              </button>
            ) : null}
          </div>

          {activeTutorTurns.length > 0 ? (
            <ol className="al-feynman__turns al-tutor__turns">
              {activeTutorTurns.map((turn, idx) => (
                <li
                  key={`${turn.role}-${idx}`}
                  className="al-feynman__turn"
                  data-role={turn.role}
                >
                  <div className="al-feynman__turn-meta">
                    <span>{turn.role === "assistant" ? "Node Tutor" : "You"}</span>
                    {turn.providerLabel ? (
                      <span className="al-feynman__turn-provider">
                        {turn.providerLabel}
                      </span>
                    ) : null}
                  </div>
                  <div className="al-feynman__turn-body">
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
                </li>
              ))}
            </ol>
          ) : null}

          <form
            className="al-tutor__form"
            onSubmit={(e) => {
              e.preventDefault();
              void submitTutorQuestion(tutorQuestion);
            }}
          >
            <input
              type="text"
              className="al-tutor__input"
              aria-label="Ask about this node"
              placeholder={`Ask about "${tutorContext.nodeTitle}" or current simulation state…`}
              value={tutorQuestion}
              onChange={(e) => setTutorQuestion(e.target.value)}
            />
            <button
              type="submit"
              className="al-course-btn al-course-btn--primary"
              disabled={tutorBusy || !tutorQuestion.trim()}
            >
              {tutorBusy ? "Thinking…" : "Ask"}
            </button>
          </form>
        </section>
      ) : null}

      {/* Source Freshness & Incremental Recompile Drawer */}
      {openDrawer === "freshness" && hasLessonContent ? (
        <section
          className="al-course-drawer al-freshness"
          aria-label="Source Freshness & Drift Detection"
          data-testid="freshness-drawer"
        >
          <div className="al-course-drawer__head">
            <div>
              <span className="al-course-drawer__kicker">
                SOURCE FRESHNESS &amp; DRIFT DETECTION
              </span>
              <p className="al-course-drawer__sub">
                Compiled {manifest.compiledAt.slice(0, 10)} ·{" "}
                {manifest.citations.length} tracked citation
                {manifest.citations.length === 1 ? "" : "s"}
                {freshnessReport
                  ? ` · ${freshnessReport.driftedCount} drifted · ${freshnessReport.supersededCount} superseded`
                  : ""}
              </p>
            </div>
            <div className="al-course-bar__group">
              <button
                type="button"
                className="al-course-btn"
                disabled={freshnessBusy}
                onClick={() => void runFreshnessScan()}
              >
                {freshnessBusy ? "Scanning…" : "Re-check"}
              </button>
              <button
                type="button"
                className="al-course-btn"
                onClick={() => setOpenDrawer("none")}
              >
                Close
              </button>
            </div>
          </div>

          {freshnessReport && freshnessReport.localFileUpdates.length > 0 ? (
            <div className="al-freshness__local-alert" role="status">
              <strong>
                {freshnessReport.localFileUpdates.length} local source file
                {freshnessReport.localFileUpdates.length === 1 ? "" : "s"}{" "}
                modified since last compile:
              </strong>
              <ul className="al-freshness__local-list">
                {freshnessReport.localFileUpdates.map((file) => (
                  <li key={file.path}>
                    <code>{file.path}</code> · updated{" "}
                    {file.modifiedAt.slice(0, 10)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {freshnessReport ? (
            <ul className="al-freshness__list">
              {freshnessReport.items.map((item) => (
                <li
                  key={item.id}
                  className="al-freshness__item"
                  data-drift={item.driftStatus}
                >
                  <div className="al-freshness__item-main">
                    <div className="al-freshness__item-head">
                      <span
                        className="al-freshness__badge"
                        data-drift={item.driftStatus}
                      >
                        {item.driftStatus === "override-active"
                          ? "OVR ACTIVE"
                          : item.driftStatus === "superseded"
                            ? "SUPERSEDED"
                            : item.driftStatus === "aging"
                              ? "AGING"
                              : "FRESH"}
                      </span>
                      <span className="al-freshness__source">
                        {item.sourceType.toUpperCase()} /{" "}
                        {item.timestamp.slice(0, 10)} ({item.ageDays}d)
                      </span>
                    </div>
                    <div className="al-freshness__title">{item.title}</div>
                    <div className="al-freshness__detail">{item.detail}</div>
                  </div>
                  {item.affectedNodeIds.length > 0 ? (
                    <div className="al-freshness__nodes">
                      {item.affectedNodeIds.map((nid) => (
                        <button
                          key={nid}
                          type="button"
                          className="al-course-btn"
                          onClick={() => {
                            setActiveNodeId(nid);
                            setOpenDrawer("none");
                          }}
                        >
                          {nodeTitleById.get(nid) ?? nid}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="al-course-drawer__empty">
              Checking source timestamps and local file modifications…
            </p>
          )}

          <div className="al-freshness__foot">
            <code className="al-freshness__cmd">
              {recompileCommand(freshnessReport?.affectedNodeIds ?? [])}
            </code>
            <div className="al-course-bar__group">
              <button
                type="button"
                className="al-course-btn"
                onClick={() =>
                  copyRecompileCommand(freshnessReport?.affectedNodeIds ?? [])
                }
              >
                {recompileCopied ? "Copied ✓" : "Copy Re-sync Command"}
              </button>
              <button
                type="button"
                className="al-course-btn al-course-btn--primary"
                onClick={() => {
                  if (book) book.recompileChapter();
                  else startBackgroundCompile(manifest.request);
                  setOpenDrawer("none");
                }}
              >
                {book ? "Recompile Chapter" : "Recompile Course"}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {desktopRuntime ? (
        <ExportStaticSiteModal
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          courses={[
            {
              slug: manifest.request.slug,
              topic: manifest.request.topic,
              preferredStudio: manifest.request.preferredStudio,
            },
          ]}
          initialSelectedSlugs={[manifest.request.slug]}
        />
      ) : null}
    </div>
  );
}
