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
  getCurrentSearchParams,
  isDesktopRuntime,
  isStaticSiteMode,
} from "../../platform";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import {
  extractRecallChallenge,
  formatReviewCountdown,
  isReviewDue,
} from "../../runtime/spacedReview";
import { getCachedStaticCatalog } from "../../runtime/staticCatalog";
import { ExportStaticSiteModal } from "../export/ExportStaticSiteModal";

export function CourseToolbar({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const { design, setDesign } = useDesignSystem();
  const {
    manifest,
    state,
    visibleNodes,
    prunedCount,
    activeNodeId,
    activeView,
    setActiveNodeId,
    setActiveView,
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
  } = useCourseRuntime();

  const [openDrawer, setOpenDrawer] = useState<"none" | "dag" | "review">("none");
  const [activeReviewNodeId, setActiveReviewNodeId] = useState<string | null>(null);
  const [reviewGateState, setReviewGateState] = useState<RetrievalGateState>({
    selectedId: null,
    attempts: 0,
    revealed: false,
  });
  const [reviewRubricDraft, setReviewRubricDraft] = useState("");
  const [reviewRubricRevealed, setReviewRubricRevealed] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const desktopRuntime = isDesktopRuntime();
  const staticSite = isStaticSiteMode();
  const staticCatalog = staticSite ? getCachedStaticCatalog() : null;
  const isStandaloneStaticExport = Boolean(
    staticSite && staticCatalog && staticCatalog.courses.length === 1,
  );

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
    () => new Map(manifest.nodes.map((n) => [n.id, n.title])),
    [manifest.nodes],
  );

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
            MASTERY {String(masteredCount).padStart(2, "0")}/
            {String(visibleNodes.length).padStart(2, "0")}
          </span>
        </div>

        <div className="al-course-bar__group">
          {manifest.calibrationQuestions.length > 0 ? (
            <button
              type="button"
              className="al-course-btn"
              data-active={calibrationOpen ? "true" : "false"}
              onClick={() => setCalibrationOpen(!calibrationOpen)}
            >
              {state.calibration.completed ? "Calibration ✓" : "Calibration"}
            </button>
          ) : null}

          {prunedCount > 0 ? (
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

          {desktopRuntime ? (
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
