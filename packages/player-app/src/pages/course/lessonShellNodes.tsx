import React, { useMemo } from "react";
import type { LessonBlock } from "@atelier/schema";
import { RetrievalGate } from "@atelier/ui-primitives";
import { MODE_META } from "../../intake/modes";
import { useFlag } from "../../flags";
import type { EditorialFlowSegment, ShellNode } from "../../layouts";
import {
  makeBlockKey,
  makeBonusBlockKey,
  lessonEvidence,
  useCourseRuntime,
} from "../../runtime/CourseRuntimeContext";
import { DesignDrillBlock } from "./DesignDrillBlock";
import { GuideMarker, GuideNext, GuideStart, GuideWrapUp, lessonSteps } from "./LessonGuide";
import { ChapterRecap, LessonCoach, MisconceptionTip } from "./MentorCoaching";
import { ExerciseSetBlock } from "./ExerciseSetBlock";
import { FaultSandboxBlock } from "./FaultSandboxBlock";
import { TeachBackChallengeBlock } from "./TeachBackChallengeBlock";
import { InteractiveWidgetBlock } from "./InteractiveWidgetBlock";
import { ProseBlock } from "./ProseBlock";
import { WorkedExampleBlock } from "./WorkedExampleBlock";

export interface LessonShellOptions {
  /** Numbers lessons "2.1" within a book instead of "N-01". */
  chapterOrder?: number;
  /** Replaces the content of lessons whose chapter is not compiled yet. */
  planned?: (nodeId: string) => { subtitle: string; body: React.ReactNode };
}

const SPRINT_OPTIONS: LessonShellOptions = {};

function BonusBlockFrame({
  kindLabel,
  onRemove,
  children,
}: {
  kindLabel: string;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="al-bonus-block" data-testid="saved-bonus-block">
      <div className="al-bonus-block__head">
        <span className="al-bonus-block__badge">AI PRACTICE</span>
        <span className="al-bonus-block__kind">{kindLabel}</span>
        <button
          type="button"
          className="al-bonus-block__remove"
          aria-label={`Remove saved AI practice ${kindLabel}`}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>
      <div className="al-bonus-block__body">{children}</div>
    </div>
  );
}

const BONUS_KIND_LABELS: Record<LessonBlock["kind"], string> = {
  prose: "Note",
  "retrieval-gate": "Retrieval Check",
  "interactive-widget": "Simulation",
  "fault-sandbox": "Fault Sandbox",
  "teach-back-challenge": "Teach-Back",
  "worked-example": "Worked Example",
  "exercise-set": "Practice Variation",
  "design-drill": "Design Drill",
};

/** Renders the open manifest's visible nodes into layout-agnostic slots. */
export function useLessonShellNodes(
  options: LessonShellOptions = SPRINT_OPTIONS,
): ShellNode[] {
  const evidenceMode = useFlag("evidence-mastery") === "on";
  const guided = useFlag("guided-workshops") === "on";
  const coaching = useFlag("adaptive-mentor") === "on";
  const {
    manifest,
    state,
    visibleNodes,
    getRetrievalState,
    setRetrievalState,
    getSavedBonusBlocks,
    removeBonusBlock,
    getNodeMastery,
    toggleNodeMastered,
  } = useCourseRuntime();

  const citationNumberById = useMemo(() => {
    const map = new Map<string, number>();
    manifest.citations.forEach((c, idx) => {
      map.set(c.id, idx + 1);
    });
    return map;
  }, [manifest.citations]);

  const citationById = useMemo(
    () => new Map(manifest.citations.map((c) => [c.id, c])),
    [manifest.citations],
  );

  const nodeTitleById = useMemo(
    () => new Map(manifest.nodes.map((n) => [n.id, n.title])),
    [manifest.nodes],
  );

  return useMemo<ShellNode[]>(() => {
    return visibleNodes.map((node, idx) => {
      const evidence = evidenceMode ? lessonEvidence(node, state, true) : null;
      const masteryStatus = evidence?.status ?? getNodeMastery(node.id);
      const isMastered =
        masteryStatus === "mastered" || masteryStatus === "pre-mastered";

      const plannedView = options.planned?.(node.id);
      const steps = guided && !plannedView ? lessonSteps(node) : [];
      const guideIndex = steps.findIndex((step) => step.key === state.lessonNotes[node.id]?.step);
      const narrativeItems: React.ReactNode[] = [];
      const stageItems: React.ReactNode[] = [];
      const editorialFlow: EditorialFlowSegment[] = [];
      let pendingEditorialNarrative: React.ReactNode[] = [];
      let flowSegmentIdx = 0;

      const flushEditorialNarrative = () => {
        if (pendingEditorialNarrative.length === 0) return;
        const items = pendingEditorialNarrative;
        pendingEditorialNarrative = [];
        editorialFlow.push({
          key: `${node.id}-flow-narr-${flowSegmentIdx++}`,
          kind: "narrative",
          content: <div className="al-node-blocks">{items}</div>,
        });
      };

      const pushNarrative = (el: React.ReactNode) => {
        narrativeItems.push(el);
        pendingEditorialNarrative.push(el);
      };

      const pushStage = (key: string, el: React.ReactNode) => {
        stageItems.push(el);
        flushEditorialNarrative();
        editorialFlow.push({
          key: `${key}-flow-stage`,
          kind: "stage",
          content: <div className="al-stage-stack">{el}</div>,
        });
      };

      if (node.prunedByTimeBudget) {
        pushNarrative(
          <div key={`${node.id}-pruned`} className="al-pruned-note">
            <strong>Optional deep dive</strong> —{" "}
            {node.pruneReason ??
              "Pruned from the default schedule to fit your time budget."}
          </div>,
        );
      }

      if (coaching && !plannedView) {
        pushNarrative(<LessonCoach key={`${node.id}-coach`} node={node} />);
      }
      if (steps.length) {
        pushNarrative(<GuideStart key={`${node.id}-guide`} node={node} steps={steps} />);
      }
      node.blocks.forEach((block, blockIdx) => {
        const blockKey = makeBlockKey(node.id, blockIdx);
        const guideControl = (suffix: string, control: React.ReactNode) => {
          if (block.kind === "prose" || block.kind === "retrieval-gate" || block.kind === "teach-back-challenge") {
            pushNarrative(control);
          } else {
            pushStage(`${blockKey}-${suffix}`, control);
          }
        };
        if (guideIndex === blockIdx) {
          guideControl("guide", <GuideMarker key={`${blockKey}-guide`} nodeId={node.id} steps={steps} index={blockIdx} />);
        }
        if (block.kind === "prose") {
          pushNarrative(
            <ProseBlock
              key={blockKey}
              nodeId={node.id}
              block={block}
              citationNumberById={citationNumberById}
            />,
          );
        } else if (block.kind === "retrieval-gate") {
          const gate = getRetrievalState(blockKey);
          pushNarrative(
            <RetrievalGate
              key={blockKey}
              timing={block.timing}
              prompt={block.prompt}
              options={block.options}
              correctOptionId={block.correctOptionId}
              state={gate}
              onStateChange={(next) =>
                setRetrievalState(node.id, blockKey, next)
              }
            />,
          );
          if (coaching && gate.selectedId && gate.selectedId !== block.correctOptionId) {
            const missed = block.options.find((option) => option.id === gate.selectedId);
            if (missed) pushNarrative(
              <MisconceptionTip key={`${blockKey}-watch`} nodeId={node.id} blockKey={blockKey} label={missed.label} />,
            );
          }
        } else if (block.kind === "teach-back-challenge") {
          pushNarrative(
            <TeachBackChallengeBlock
              key={blockKey}
              nodeId={node.id}
              blockKey={blockKey}
              block={block}
            />,
          );
        } else if (block.kind === "interactive-widget") {
          pushStage(
            blockKey,
            <InteractiveWidgetBlock
              key={blockKey}
              nodeId={node.id}
              blockKey={blockKey}
              block={block}
            />,
          );
        } else if (block.kind === "fault-sandbox") {
          pushStage(
            blockKey,
            <FaultSandboxBlock
              key={blockKey}
              nodeId={node.id}
              blockKey={blockKey}
              block={block}
            />,
          );
        } else if (block.kind === "worked-example") {
          pushStage(
            blockKey,
            <WorkedExampleBlock
              key={blockKey}
              nodeId={node.id}
              blockKey={blockKey}
              block={block}
            />,
          );
        } else if (block.kind === "exercise-set") {
          pushStage(
            blockKey,
            <ExerciseSetBlock
              key={blockKey}
              nodeId={node.id}
              blockKey={blockKey}
              block={block}
            />,
          );
        } else if (block.kind === "design-drill") {
          pushStage(
            blockKey,
            <DesignDrillBlock
              key={blockKey}
              nodeId={node.id}
              blockKey={blockKey}
              block={block}
            />,
          );
        }
        if (guideIndex === blockIdx) {
          guideControl("next", <GuideNext key={`${blockKey}-next`} nodeId={node.id} steps={steps} index={blockIdx} />);
        }
      });

      const savedBonus = plannedView ? [] : getSavedBonusBlocks(node.id);
      savedBonus.forEach((block, bonusIdx) => {
        const blockKey = makeBonusBlockKey(node.id, bonusIdx);
        const kindLabel = BONUS_KIND_LABELS[block.kind] ?? "Practice";
        const onRemove = () => removeBonusBlock(node.id, bonusIdx);
        if (block.kind === "retrieval-gate") {
          pushNarrative(
            <BonusBlockFrame
              key={blockKey}
              kindLabel={kindLabel}
              onRemove={onRemove}
            >
              <RetrievalGate
                timing={block.timing}
                prompt={block.prompt}
                options={block.options}
                correctOptionId={block.correctOptionId}
                state={getRetrievalState(blockKey)}
                onStateChange={(next) =>
                  setRetrievalState(node.id, blockKey, next)
                }
              />
            </BonusBlockFrame>,
          );
        } else if (block.kind === "teach-back-challenge") {
          pushNarrative(
            <BonusBlockFrame
              key={blockKey}
              kindLabel={kindLabel}
              onRemove={onRemove}
            >
              <TeachBackChallengeBlock
                nodeId={node.id}
                blockKey={blockKey}
                block={block}
              />
            </BonusBlockFrame>,
          );
        } else if (block.kind === "fault-sandbox") {
          pushStage(
            blockKey,
            <BonusBlockFrame
              key={blockKey}
              kindLabel={kindLabel}
              onRemove={onRemove}
            >
              <FaultSandboxBlock
                nodeId={node.id}
                blockKey={blockKey}
                block={block}
              />
            </BonusBlockFrame>,
          );
        } else if (block.kind === "worked-example") {
          pushStage(
            blockKey,
            <BonusBlockFrame
              key={blockKey}
              kindLabel={kindLabel}
              onRemove={onRemove}
            >
              <WorkedExampleBlock
                nodeId={node.id}
                blockKey={blockKey}
                block={block}
              />
            </BonusBlockFrame>,
          );
        } else if (block.kind === "exercise-set") {
          pushStage(
            blockKey,
            <BonusBlockFrame
              key={blockKey}
              kindLabel={kindLabel}
              onRemove={onRemove}
            >
              <ExerciseSetBlock
                nodeId={node.id}
                blockKey={blockKey}
                block={block}
              />
            </BonusBlockFrame>,
          );
        } else if (block.kind === "design-drill") {
          pushStage(
            blockKey,
            <BonusBlockFrame
              key={blockKey}
              kindLabel={kindLabel}
              onRemove={onRemove}
            >
              <DesignDrillBlock
                nodeId={node.id}
                blockKey={blockKey}
                block={block}
              />
            </BonusBlockFrame>,
          );
        }
      });

      if (steps.length && (guideIndex >= node.blocks.length || state.lessonNotes[node.id]?.reflection)) {
        const wrap = <GuideWrapUp key={`${node.id}-wrap`} node={node} steps={steps} index={guideIndex} />;
        if (stageItems.length) {
          stageItems.push(wrap);
          flushEditorialNarrative();
          pendingEditorialNarrative.push(wrap);
        } else {
          pushNarrative(wrap);
        }
      }
      const unmetPrereqs = node.prerequisites.filter((prereqId) => {
        const s = getNodeMastery(prereqId);
        return s !== "mastered" && s !== "pre-mastered";
      });

      if (plannedView) {
        pushNarrative(
          <React.Fragment key={`${node.id}-planned`}>{plannedView.body}</React.Fragment>,
        );
      } else pushNarrative(
        <div key={`${node.id}-mastery-foot`} className="al-node-mastery-bar">
          <div className="al-node-mastery-bar__info">
            <span className="al-mastery-pill" data-status={masteryStatus}>
              {evidence?.label ?? masteryStatus}
            </span>
            {evidence && masteryStatus !== "pre-mastered" ? (
              <span className="al-node-mastery-bar__prereqs al-tabular">
                {evidence.requiredGates
                  ? `${evidence.passedGates}/${evidence.requiredGates} assessments passed`
                  : "No graded assessments"}
                {!isMastered ? " · Manual completion only advances your plan." : null}
              </span>
            ) : null}
            {node.prerequisites.length > 0 ? (
              <span className="al-node-mastery-bar__prereqs">
                {unmetPrereqs.length === 0
                  ? "All prerequisites mastered"
                  : `Prerequisites pending: ${unmetPrereqs
                      .map((id) => nodeTitleById.get(id) ?? id)
                      .join(", ")}`}
              </span>
            ) : (
              <span className="al-node-mastery-bar__prereqs">
                Foundational node
              </span>
            )}
          </div>
          {evidence && isMastered ? null : (
            <button
              type="button"
              className="al-course-btn"
              data-active={isMastered ? "true" : "false"}
              onClick={() => toggleNodeMastered(node.id)}
            >
              {masteryStatus === "completed" ? "Undo completion"
                : evidence ? "Mark complete" : isMastered ? "Mastered ✓" : "Mark node mastered"}
            </button>
          )}
        </div>,
      );
      if (coaching && options.chapterOrder && !plannedView) {
        pushNarrative(<ChapterRecap key={`${node.id}-recap`} />);
      }
      flushEditorialNarrative();

      const modeLabels = node.activeModes.map((m) => MODE_META[m].label);

      const nodeCitationIds = new Set<string>();
      for (const block of node.blocks) {
        if (block.kind === "prose") {
          for (const cid of block.citationIds) {
            nodeCitationIds.add(cid);
          }
        }
      }
      const nodeHasOverride = [...nodeCitationIds].some(
        (cid) => citationById.get(cid)?.status === "tribal-override",
      );
      const provenance =
        nodeCitationIds.size > 0
          ? { count: nodeCitationIds.size, hasOverride: nodeHasOverride }
          : undefined;

      const prereqLabel =
        node.prerequisites.length === 0
          ? guided ? "No prerequisites" : "Foundational node"
          : `Requires ${node.prerequisites
              .map((id) => nodeTitleById.get(id) ?? id)
              .join(", ")}`;

      return {
        id: node.id,
        index: idx,
        code: options.chapterOrder
          ? `${options.chapterOrder}.${idx + 1}`
          : `N-${String(idx + 1).padStart(2, "0")}`,
        title: node.title,
        subtitle: plannedView?.subtitle ?? `Day ${node.dayIndex} · ${prereqLabel}`,
        estimatedMinutes: node.estimatedMinutes,
        prerequisites: node.prerequisites,
        position: node.position,
        tags: modeLabels,
        dayIndex: plannedView ? undefined : node.dayIndex,
        masteryStatus,
        isPruned: node.prunedByTimeBudget,
        pruneReason: node.pruneReason,
        provenance,
        narrative: <div className="al-node-blocks">{narrativeItems}</div>,
        stage:
          stageItems.length > 0 ? (
            <div className="al-stage-stack">{stageItems}</div>
          ) : undefined,
        editorialFlow,
      };
    });
  }, [
    citationById,
    citationNumberById,
    evidenceMode,
    guided,
    coaching,
    state,
    getNodeMastery,
    getRetrievalState,
    getSavedBonusBlocks,
    nodeTitleById,
    options,
    removeBonusBlock,
    setRetrievalState,
    toggleNodeMastered,
    visibleNodes,
  ]);
}
