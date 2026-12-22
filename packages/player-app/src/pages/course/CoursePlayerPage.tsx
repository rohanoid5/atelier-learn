import React, { useEffect, useMemo, useState } from "react";
import { RetrievalGate } from "@atelier/ui-primitives";
import { useDesignSystem } from "../../design-system";
import { MODE_META } from "../../intake/modes";
import { compileCommandFor } from "../../intake/request";
import {
  isAuthoringEnabled,
  isDesktopRuntime,
  isStaticSiteMode,
} from "../../platform";
import {
  EditorialLayout,
  InstrumentLayout,
  SpatialLayout,
  type EditorialFlowSegment,
  type ShellNode,
} from "../../layouts";
import {
  getCompiledCourse,
  loadCompiledCourse,
  type CourseLookupResult,
} from "../../runtime/courseRegistry";
import {
  CourseRuntimeProvider,
  makeBlockKey,
  useCourseRuntime,
} from "../../runtime/CourseRuntimeContext";
import { CalibrationPanel } from "./CalibrationPanel";
import { CapstoneView } from "./CapstoneView";
import { CourseToolbar } from "./CourseToolbar";
import { FaultSandboxBlock } from "./FaultSandboxBlock";
import { FeynmanChallengerBlock } from "./FeynmanChallengerBlock";
import { InteractiveWidgetBlock } from "./InteractiveWidgetBlock";
import { ProseBlock } from "./ProseBlock";

const GOAL_LABELS: Record<string, string> = {
  "conceptual-fluency": "Conceptual Fluency",
  "on-call-readiness": "On-Call Readiness",
  "build-from-scratch": "Build From Scratch",
  "exam-mastery": "Exam Mastery",
};

function CoursePlayerShell({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const { design } = useDesignSystem();
  const {
    manifest,
    visibleNodes,
    activeNodeId,
    activeView,
    setActiveNodeId,
    setActiveView,
    getRetrievalState,
    setRetrievalState,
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

  const shellNodes = useMemo<ShellNode[]>(() => {
    return visibleNodes.map((node, idx) => {
      const masteryStatus = getNodeMastery(node.id);
      const isMastered =
        masteryStatus === "mastered" || masteryStatus === "pre-mastered";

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

      node.blocks.forEach((block, blockIdx) => {
        const blockKey = makeBlockKey(node.id, blockIdx);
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
          pushNarrative(
            <RetrievalGate
              key={blockKey}
              timing={block.timing}
              prompt={block.prompt}
              options={block.options}
              correctOptionId={block.correctOptionId}
              state={getRetrievalState(blockKey)}
              onStateChange={(next) =>
                setRetrievalState(node.id, blockKey, next)
              }
            />,
          );
        } else if (block.kind === "feynman-challenger") {
          pushNarrative(
            <FeynmanChallengerBlock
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
        }
      });

      const unmetPrereqs = node.prerequisites.filter((prereqId) => {
        const s = getNodeMastery(prereqId);
        return s !== "mastered" && s !== "pre-mastered";
      });

      pushNarrative(
        <div key={`${node.id}-mastery-foot`} className="al-node-mastery-bar">
          <div className="al-node-mastery-bar__info">
            <span className="al-mastery-pill" data-status={masteryStatus}>
              {masteryStatus}
            </span>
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
          <button
            type="button"
            className="al-course-btn"
            data-active={isMastered ? "true" : "false"}
            onClick={() => toggleNodeMastered(node.id)}
          >
            {isMastered ? "Mastered ✓" : "Mark node mastered"}
          </button>
        </div>,
      );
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
          ? "Foundational node"
          : `Requires ${node.prerequisites
              .map((id) => nodeTitleById.get(id) ?? id)
              .join(", ")}`;

      return {
        id: node.id,
        index: idx,
        code: `N-${String(idx + 1).padStart(2, "0")}`,
        title: node.title,
        subtitle: `Day ${node.dayIndex} · ${prereqLabel}`,
        estimatedMinutes: node.estimatedMinutes,
        prerequisites: node.prerequisites,
        position: node.position,
        tags: modeLabels,
        dayIndex: node.dayIndex,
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
    getNodeMastery,
    getRetrievalState,
    nodeTitleById,
    setRetrievalState,
    toggleNodeMastered,
    visibleNodes,
  ]);

  const timeBudgetLabel = `${manifest.request.timeBudget.days} DAYS × ${manifest.request.timeBudget.minutesPerDay} MIN`;
  const courseSubtitle = `${GOAL_LABELS[manifest.request.goal] ?? manifest.request.goal} · ${manifest.request.priorKnowledge} track`;

  const topSlot = (
    <>
      <CourseToolbar navigate={navigate} />
      <CalibrationPanel />
    </>
  );

  const footerSlot = (
    <div className="al-capstone-cta">
      <div>
        <span className="al-capstone-cta__kicker">FINAL MILESTONE</span>
        <div className="al-capstone-cta__title">{manifest.capstone.title}</div>
      </div>
      <button
        type="button"
        className="al-course-btn al-course-btn--primary"
        onClick={() => setActiveView("capstone")}
      >
        Open Capstone Rubric ({manifest.capstone.estimatedMinutes}m)
      </button>
    </div>
  );

  if (activeView === "capstone") {
    return (
      <div className="al-course-capstone-shell">
        <CourseToolbar navigate={navigate} />
        <CapstoneView />
      </div>
    );
  }

  const shellProps = {
    courseTitle: manifest.request.topic,
    courseSubtitle,
    timeBudgetLabel,
    nodes: shellNodes,
    activeNodeId,
    onSelectNode: setActiveNodeId,
    topSlot,
    footerSlot,
  };

  if (design === "instrument") {
    return <InstrumentLayout {...shellProps} />;
  }
  if (design === "spatial") {
    return <SpatialLayout {...shellProps} />;
  }
  return <EditorialLayout {...shellProps} />;
}

export function CoursePlayerPage({
  slug,
  navigate,
}: {
  slug: string;
  navigate: (path: string) => void;
}) {
  const desktopRuntime = isDesktopRuntime();
  const staticSite = isStaticSiteMode();
  const needsAsyncLookup = desktopRuntime || staticSite;
  const initialLookup = getCompiledCourse(slug);
  const [lookup, setLookup] = useState<CourseLookupResult>(initialLookup);
  const [loadingRemote, setLoadingRemote] = useState<boolean>(
    needsAsyncLookup && initialLookup.status === "not-found",
  );

  useEffect(() => {
    const syncLookup = getCompiledCourse(slug);
    setLookup(syncLookup);

    if (!needsAsyncLookup || (staticSite && syncLookup.status !== "not-found")) {
      setLoadingRemote(false);
      return;
    }

    let cancelled = false;
    if (syncLookup.status === "not-found") {
      setLoadingRemote(true);
    }
    void loadCompiledCourse(slug).then((resolved) => {
      if (cancelled) return;
      if (resolved.status !== "not-found" || syncLookup.status === "not-found") {
        setLookup(resolved);
      }
      setLoadingRemote(false);
    });

    return () => {
      cancelled = true;
    };
  }, [needsAsyncLookup, slug]);

  if (loadingRemote && lookup.status === "not-found") {
    return (
      <main className="al-not-found">
        <div className="al-not-found__code">COURSE // LOADING</div>
        <h1>
          {staticSite
            ? `Loading “${slug}” course manifest…`
            : `Loading “${slug}” from Desktop Studio…`}
        </h1>
      </main>
    );
  }

  if (lookup.status === "not-found") {
    return (
      <main className="al-not-found">
        <div className="al-not-found__code">COURSE // NOT COMPILED</div>
        <h1>Course “{slug}” has no compiled manifest yet</h1>
        <p>
          Compile it with your coding harness using{" "}
          <code>{compileCommandFor(slug)}</code>. Once{" "}
          <code>courses/{slug}/manifest.json</code> exists, Vite hot-reloads it
          with zero restart.
        </p>
        <div className="al-intake-actions">
          <button
            type="button"
            className="al-intake-btn"
            data-variant="primary"
            onClick={() => navigate("/")}
          >
            Back to courses
          </button>
          {isAuthoringEnabled() ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              onClick={() => navigate("/new")}
            >
              Configure a new course
            </button>
          ) : null}
        </div>
      </main>
    );
  }

  if (lookup.status === "invalid" || !lookup.manifest) {
    return (
      <main className="al-not-found">
        <div className="al-not-found__code">COURSE // INVALID MANIFEST</div>
        <h1>Manifest validation failed for “{slug}”</h1>
        <p>
          Run <code>pnpm check</code> to inspect full diagnostics.
        </p>
        {lookup.issues && lookup.issues.length > 0 ? (
          <ul className="al-course-error-list">
            {lookup.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        ) : null}
        <button
          type="button"
          className="al-intake-btn"
          data-variant="primary"
          onClick={() => navigate("/")}
        >
          Back to courses
        </button>
      </main>
    );
  }

  return (
    <CourseRuntimeProvider manifest={lookup.manifest}>
      <CoursePlayerShell navigate={navigate} />
    </CourseRuntimeProvider>
  );
}
