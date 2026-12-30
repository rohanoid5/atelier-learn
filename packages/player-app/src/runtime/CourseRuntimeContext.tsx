import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  CourseManifest,
  DesignStudio,
  ExerciseItem,
  EstimatorInput,
  LessonBlock,
  WidgetParamSpec,
} from "@atelier/schema";
import {
  createDefaultDesignDrillState,
  createDefaultExerciseItemState,
  isExerciseItemSolved,
  type DesignDrillState,
  type ExerciseSetState,
  type FaultSandboxState,
  type RetrievalGateState,
} from "@atelier/ui-primitives";
import { readUrlStudioParam, useDesignSystem } from "../design-system";
import { getFlag, useFlag } from "../flags";
import { readBookmark, type Bookmark } from "./studySession";
import { recordRun } from "./coaching";
import type { MentorStance } from "../platform/provider";
import { getCurrentSearchParams } from "../platform/router";
import { getStorageAdapter } from "../platform/storage";
import { validateBonusExerciseBlock } from "../pages/course/nodeTutor";
import {
  createEmptyProjectWorkspaceState,
  type CalibrationProgress,
  type TeachBackBlockState,
  type LearnerProfile,
  type LessonNotes,
  type NodeMasteryStatus,
  type PersistedCourseState,
  type ProjectWorkspaceState,
} from "./persistence";
import {
  bringReviewForward,
  completeNodeReview,
  isReviewDue,
  scheduleNodeReview,
  sortReviewQueue,
  type ReviewOutcome,
  type SpacedReviewItem,
} from "./spacedReview";

export type CourseActivitySignal =
  | "fault-sandbox"
  | "dag-map"
  | "long-form-prose";

export interface StudioAdaptationSuggestion {
  activity: CourseActivitySignal;
  targetStudio: DesignStudio;
  reason: string;
}

export type ActiveCourseView = "nodes" | "capstone";

export interface PendingMentorRequest {
  prompt: string;
  stance?: MentorStance;
}

export function makeBlockKey(nodeId: string, blockIndex: number): string {
  return `${nodeId}::${blockIndex}`;
}

export function makeBonusBlockKey(nodeId: string, bonusIndex: number): string {
  return `${nodeId}::bonus::${bonusIndex}`;
}

function reindexBonusRecord<T>(
  record: Record<string, T>,
  nodeId: string,
  removedIndex: number,
  previousLength: number,
): Record<string, T> {
  let changed = false;
  const next: Record<string, T> = { ...record };
  for (let i = removedIndex; i < previousLength; i++) {
    const curKey = makeBonusBlockKey(nodeId, i);
    const nextKey = makeBonusBlockKey(nodeId, i + 1);
    if (i < previousLength - 1 && nextKey in record) {
      next[curKey] = record[nextKey]!;
      changed = true;
    } else if (curKey in next) {
      delete next[curKey];
      changed = true;
    }
  }
  return changed ? next : record;
}

export function defaultTeachBackState(): TeachBackBlockState {
  return {
    explanation: "",
    probeResponses: {},
    revealedProbes: 1,
    checkedRubricIndices: [],
  };
}

export function defaultRetrievalState(): RetrievalGateState {
  return {
    selectedId: null,
    attempts: 0,
    revealed: false,
  };
}

export function defaultSandboxState(brokenCode: string): FaultSandboxState {
  return {
    code: brokenCode,
    revealedHints: 0,
    results: null,
    runCount: 0,
  };
}

function collectInitialNodeParams(
  node: CourseManifest["nodes"][number],
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const block of node.blocks) {
    if (block.kind === "interactive-widget") {
      for (const [key, value] of Object.entries(block.initialParams)) {
        if (merged[key] === undefined) {
          merged[key] = value;
        }
      }
    }
  }
  return merged;
}

function collectNodeParamSpecs(
  node: CourseManifest["nodes"][number],
): Record<string, WidgetParamSpec> {
  const merged: Record<string, WidgetParamSpec> = {};
  for (const block of node.blocks) {
    if (block.kind === "interactive-widget" && block.paramSpecs) {
      for (const [key, spec] of Object.entries(block.paramSpecs)) {
        if (merged[key] === undefined) {
          merged[key] = spec;
        }
      }
    }
  }
  return merged;
}

export function lessonEvidence(
  node: CourseManifest["nodes"][number],
  state: PersistedCourseState,
  evidenceMode: boolean,
) {
  const existing = state.mastery[node.id];
  let requiredGates = 0;
  let passedGates = 0;
  let touched = existing === "in-progress";
  let practiced = false;

  node.blocks.forEach((block, index) => {
    const key = makeBlockKey(node.id, index);
    if (block.kind === "retrieval-gate") {
      requiredGates += 1;
      const gate = state.retrievalGates[key];
      if (gate && gate.attempts > 0) practiced = true;
      if (gate && gate.selectedId === block.correctOptionId && (!evidenceMode || gate.attempts > 0)) {
        passedGates += 1;
      }
    } else if (block.kind === "fault-sandbox") {
      const sb = state.sandboxDrafts[key];
      if (sb?.runCount) practiced = true;
      if (sb && (sb.runCount > 0 || sb.code !== block.brokenCode)) touched = true;
      // Legacy sandboxes without tests only check for edits and balanced delimiters.
      if (evidenceMode && !block.assertions?.length) return;
      requiredGates += 1;
      if (
        sb &&
        sb.results &&
        sb.results.length > 0 &&
        (!evidenceMode || block.assertions?.every(
          (spec) => sb.results?.some((r) => r.id === spec.id && r.passed),
        )) &&
        sb.results.every((r) => r.passed)
      ) {
        passedGates += 1;
      }
    } else if (block.kind === "teach-back-challenge") {
      requiredGates += 1;
      const teachBack = state.teachBackDrafts[key];
      if (teachBack && teachBack.explanation.trim().length > 0) touched = true;
      if (teachBack?.checkedRubricIndices.length) practiced = true;
      if (
        teachBack &&
        teachBack.explanation.trim().length > 0 &&
        block.rubricKeyPoints.every((_, i) => teachBack.checkedRubricIndices.includes(i))
      ) {
        passedGates += 1;
      }
    } else if (block.kind === "worked-example") {
      const stepIdx = state.workedExampleSteps[key];
      if (stepIdx !== undefined && stepIdx > 0) touched = true;
    } else if (block.kind === "exercise-set") {
      requiredGates += 1;
      const setState = state.exerciseSets[key];
      if (setState) {
        const anyTouched = block.exercises.some((ex) => {
          const item = setState.items[ex.id];
          return Boolean(
            item && (item.runCount > 0 || item.code !== ex.starterCode),
          );
        });
        if (anyTouched) touched = true;
        if (block.exercises.some((ex) => setState.items[ex.id]?.runCount)) practiced = true;
        const allSolved = block.exercises.every((ex) => {
          const item = setState.items[ex.id];
          if (!item || !isExerciseItemSolved(item)) return false;
          return !evidenceMode || (
            ex.visibleTests.every((test) => item.visibleResults?.some((r) => r.id === test.id && r.passed)) &&
            ex.hiddenTests.every((test) => item.hiddenResults?.some((r) => r.id === test.id && r.passed))
          );
        });
        if (allSolved) passedGates += 1;
      }
    } else if (block.kind === "design-drill") {
      const drillState = state.designDrills[key];
      if (drillState) {
        const anyDecision = Object.keys(drillState.selectedOptions).length > 0;
        if (anyDecision) practiced = true;
        const anyInputChanged = Boolean(
          block.estimator?.inputs.some(
            (inp) =>
              drillState.inputValues[inp.id] !== undefined &&
              drillState.inputValues[inp.id] !== inp.default,
          ),
        );
        if (anyDecision || anyInputChanged) touched = true;
      }
      const gradedCards = evidenceMode
        ? block.decisionCards.filter((card) => card.options.some((opt) => opt.recommended))
        : block.decisionCards;
      if (gradedCards.length > 0) {
        requiredGates += 1;
        const allAnswered = Boolean(
          drillState &&
            gradedCards.every((card) => {
              const selected = drillState.selectedOptions[card.id];
              if (!evidenceMode) return Boolean(selected);
              return card.options.some((opt) => opt.id === selected && opt.recommended);
            }),
        );
        if (allAnswered) passedGates += 1;
      }
    }
  });

  let status: NodeMasteryStatus = practiced || touched || state.widgetParams[node.id] ? "in-progress" : "unstarted";
  if (existing === "pre-mastered") status = existing;
  else if ((requiredGates > 0 && passedGates === requiredGates) ||
    (!evidenceMode && existing === "mastered")) status = "mastered";
  else if (existing === "completed") status = "completed";
  const retained = state.spacedReviews[node.id]?.history.at(-1)?.verified === true;
  const label = status === "mastered" || status === "pre-mastered"
    ? retained ? "Retained" : status === "pre-mastered" ? "Demonstrated by calibration" : "Demonstrated"
    : status === "completed" ? "Completed manually"
    : practiced ? "Practiced" : status === "in-progress" ? "Learning" : "Not started";
  return { status, label, passedGates, requiredGates };
}

const UNSTARTED_CALIBRATION: CalibrationProgress = {
  completed: false,
  skipped: false,
  answers: {},
};

function calibrationFor(
  state: PersistedCourseState,
  chapterId: string | undefined,
): CalibrationProgress {
  if (!chapterId) return state.calibration;
  return state.chapterCalibration[chapterId] ?? UNSTARTED_CALIBRATION;
}

function withCalibration(
  state: PersistedCourseState,
  chapterId: string | undefined,
  calibration: CalibrationProgress,
): PersistedCourseState {
  if (!chapterId) return { ...state, calibration };
  return {
    ...state,
    chapterCalibration: { ...state.chapterCalibration, [chapterId]: calibration },
  };
}

function needsCalibration(
  manifest: CourseManifest,
  calibration: CalibrationProgress,
): boolean {
  return (
    manifest.calibrationQuestions.length > 0 &&
    !calibration.completed &&
    !calibration.skipped
  );
}

interface CourseRuntimeContextValue {
  manifest: CourseManifest;
  returnVisit?: { nodeId: string; previous: Bookmark; daysAway: number };
  reviewTomorrow: (nodeId: string) => void;
  hydrated: boolean;
  /** Set when `manifest` is one chapter of an Interactive Book. */
  chapterId?: string;
  calibration: CalibrationProgress;
  state: PersistedCourseState;
  visibleNodes: CourseManifest["nodes"];
  availableDays: number[];
  activeDayFilter: number | null;
  setActiveDayFilter: (day: number | null) => void;
  prunedCount: number;
  activeNodeId: string;
  activeView: ActiveCourseView;
  setActiveNodeId: (nodeId: string) => void;
  setActiveView: (view: ActiveCourseView) => void;
  getNodeParams: (nodeId: string) => Record<string, number>;
  getNodeInitialParams: (nodeId: string) => Record<string, number>;
  getNodeParamSpecs: (nodeId: string) => Record<string, WidgetParamSpec>;
  setNodeParam: (nodeId: string, name: string, value: number) => void;
  resetNodeParams: (nodeId: string) => void;
  restoreNodeParams: (nodeId: string, params: Record<string, number>) => void;
  updateLessonNotes: (key: string, patch: Partial<LessonNotes>) => void;
  getRetrievalState: (blockKey: string) => RetrievalGateState;
  setRetrievalState: (
    nodeId: string,
    blockKey: string,
    next: RetrievalGateState,
  ) => void;
  getSandboxState: (blockKey: string, brokenCode: string) => FaultSandboxState;
  setSandboxState: (
    nodeId: string,
    blockKey: string,
    next: FaultSandboxState,
  ) => void;
  getTeachBackState: (blockKey: string) => TeachBackBlockState;
  setTeachBackState: (
    nodeId: string,
    blockKey: string,
    next: TeachBackBlockState,
  ) => void;
  getWorkedExampleStep: (blockKey: string) => number;
  setWorkedExampleStep: (
    nodeId: string,
    blockKey: string,
    stepIndex: number,
  ) => void;
  getExerciseSetState: (
    blockKey: string,
    exercises: ExerciseItem[],
  ) => ExerciseSetState;
  setExerciseSetState: (
    nodeId: string,
    blockKey: string,
    next: ExerciseSetState,
  ) => void;
  getDesignDrillState: (
    blockKey: string,
    inputs: EstimatorInput[],
  ) => DesignDrillState;
  setDesignDrillState: (
    nodeId: string,
    blockKey: string,
    next: DesignDrillState,
  ) => void;
  pendingTutorPrompt: PendingMentorRequest | null;
  requestTutorPrompt: (prompt: string, stance?: MentorStance) => void;
  clearTutorPrompt: () => void;
  mentorOpen: boolean;
  setMentorOpen: (open: boolean) => void;
  toggleMentor: () => void;
  updateLearnerProfile: (
    updater: (prev: LearnerProfile) => LearnerProfile,
  ) => void;
  getSavedBonusBlocks: (nodeId: string) => LessonBlock[];
  saveBonusBlock: (nodeId: string, block: LessonBlock) => boolean;
  removeBonusBlock: (nodeId: string, bonusIndex: number) => void;
  getNodeMastery: (nodeId: string) => NodeMasteryStatus;
  beginLesson: (nodeId: string) => void;
  toggleNodeMastered: (nodeId: string) => void;
  calibrationOpen: boolean;
  setCalibrationOpen: (open: boolean) => void;
  submitCalibration: (answers: Record<string, number>) => {
    correctCount: number;
    preMasteredIds: string[];
  };
  skipCalibration: () => void;
  setShowPrunedNodes: (show: boolean) => void;
  setAutoAdaptStudio: (enabled: boolean) => void;
  suggestion: StudioAdaptationSuggestion | null;
  signalActivity: (activity: CourseActivitySignal) => void;
  acceptSuggestion: () => void;
  dismissSuggestion: () => void;
  reviewQueue: SpacedReviewItem[];
  dueReviewCount: number;
  recordReviewOutcome: (nodeId: string, outcome: ReviewOutcome, checked?: boolean) => void;
  toggleCapstoneRubric: (index: number) => void;
  setCapstoneNotes: (notes: string) => void;
  getProjectWorkspace: (projectId: string) => ProjectWorkspaceState;
  updateProjectWorkspace: (
    projectId: string,
    updater: (prev: ProjectWorkspaceState) => ProjectWorkspaceState,
  ) => void;
}

const CourseRuntimeContext = createContext<CourseRuntimeContextValue | null>(null);

const ACTIVITY_SUGGESTIONS: Record<
  CourseActivitySignal,
  { targetStudio: DesignStudio; reason: string }
> = {
  "fault-sandbox": {
    targetStudio: "instrument",
    reason:
      "Precision Instrument places specification prose and the Fault Sandbox side-by-side for keyboard-first debugging.",
  },
  "dag-map": {
    targetStudio: "spatial",
    reason:
      "Spatial Studio turns the full prerequisite DAG into a pan-and-zoom drafting canvas.",
  },
  "long-form-prose": {
    targetStudio: "editorial",
    reason:
      "Editorial Lab offers a distraction-free serif reading column with margin provenance notes.",
  },
};

function requestedSprintNode(slug: string) {
  const params = getCurrentSearchParams();
  return params.get("node") ?? (getFlag("daily-sessions") === "on" && !params.has("review")
    ? readBookmark(slug)?.nodeId : undefined);
}

export function CourseRuntimeProvider({
  manifest,
  chapterId,
  requestedNodeId,
  onNodeSelected,
  children,
}: {
  manifest: CourseManifest;
  chapterId?: string;
  /** Books route lessons themselves, so the URL is not read here. */
  requestedNodeId?: string | null;
  /** Also receives nodes outside this manifest, so a book can switch chapters. */
  onNodeSelected?: (nodeId: string) => void;
  children: React.ReactNode;
}) {
  const slug = manifest.request.slug;
  const evidenceMode = useFlag("evidence-mastery") === "on";
  const guidedWorkshops = useFlag("guided-workshops") === "on";
  const adaptiveMentor = useFlag("adaptive-mentor") === "on";
  const [previousVisit] = useState(() => adaptiveMentor ? readBookmark(slug) : null);
  const { design, setDesign, setCourseStudio, initializeCourseDesign } =
    useDesignSystem();

  const storage = getStorageAdapter();
  const [state, setState] = useState<PersistedCourseState>(() =>
    storage.loadCourseStateSync(slug),
  );
  const [activeView, setActiveView] = useState<ActiveCourseView>("nodes");
  const [activeDayFilter, setActiveDayFilter] = useState<number | null>(() => {
    const rawDay = getCurrentSearchParams().get("day");
    if (!rawDay) return null;
    const parsed = Number(rawDay);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
  });
  const [calibrationOpen, setCalibrationOpen] = useState<boolean>(() => {
    const initial = storage.loadCourseStateSync(slug);
    return !guidedWorkshops && needsCalibration(manifest, calibrationFor(initial, chapterId));
  });
  const [suggestion, setSuggestion] = useState<StudioAdaptationSuggestion | null>(
    null,
  );
  const [pendingTutorPrompt, setPendingTutorPrompt] =
    useState<PendingMentorRequest | null>(null);
  const [mentorOpen, setMentorOpen] = useState<boolean>(false);
  const dismissedActivitiesRef = useRef<Set<CourseActivitySignal>>(new Set());

  const nodeMap = useMemo(
    () => new Map(manifest.nodes.map((node) => [node.id, node])),
    [manifest.nodes],
  );

  const initialParamsByNode = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    for (const node of manifest.nodes) {
      map.set(node.id, collectInitialNodeParams(node));
    }
    return map;
  }, [manifest.nodes]);

  const paramSpecsByNode = useMemo(() => {
    const map = new Map<string, Record<string, WidgetParamSpec>>();
    for (const node of manifest.nodes) {
      map.set(node.id, collectNodeParamSpecs(node));
    }
    return map;
  }, [manifest.nodes]);

  // Honor ?node=<nodeId> deep-link (e.g. from Home "Up Next" continuation card).
  // Runs before paint so switching chapters never flashes the wrong lesson.
  useLayoutEffect(() => {
    const rawNode = chapterId
      ? requestedNodeId
      : requestedSprintNode(slug);
    if (rawNode && nodeMap.has(rawNode)) {
      setState((prev) =>
        prev.activeNodeId === rawNode
          ? prev
          : { ...prev, activeNodeId: rawNode },
      );
    }
  }, [chapterId, nodeMap, requestedNodeId, slug]);

  // Reload state when navigating to a different course slug. A chapter change keeps
  // the state, because one record covers the whole book, and only resets the view.
  const prevScopeRef = useRef({ slug, chapterId });
  useEffect(() => {
    const prev = prevScopeRef.current;
    if (prev.slug !== slug || prev.chapterId !== chapterId) {
      prevScopeRef.current = { slug, chapterId };
      const loaded = getStorageAdapter().loadCourseStateSync(slug);
      if (prev.slug !== slug) setState(loaded);
      setActiveView("nodes");
      const rawDay = getCurrentSearchParams().get("day");
      const parsedDay = rawDay ? Number(rawDay) : NaN;
      setActiveDayFilter(
        Number.isInteger(parsedDay) && parsedDay >= 1 ? parsedDay : null,
      );
      setSuggestion(null);
      dismissedActivitiesRef.current.clear();
      setCalibrationOpen(
        !guidedWorkshops && needsCalibration(manifest, calibrationFor(loaded, chapterId)),
      );
    }
  }, [chapterId, guidedWorkshops, manifest, slug]);

  const nodeMapRef = useRef(nodeMap);
  nodeMapRef.current = nodeMap;
  const requestedNodeRef = useRef(requestedNodeId);
  requestedNodeRef.current = requestedNodeId;
  const [hydratedSlug, setHydratedSlug] = useState<string | null>(null);

  // Hydrate asynchronously from StorageAdapter (SQLite on Desktop, IndexedDB on Web) if newer
  useEffect(() => {
    void getStorageAdapter().upsertCourseCatalog({
      slug,
      topic: manifest.request.topic,
      preferredStudio: manifest.request.preferredStudio,
      compiledAt: manifest.compiledAt,
      hasManifest: chapterId === undefined,
      hasRequest: true,
      updatedAt: new Date().toISOString(),
    });
  }, [
    chapterId,
    manifest.compiledAt,
    manifest.request.preferredStudio,
    manifest.request.topic,
    slug,
  ]);

  useEffect(() => {
    let cancelled = false;
    void getStorageAdapter().loadCourseState(slug).then((persistedState) => {
      if (cancelled) return;
      setHydratedSlug(slug);
      if (!persistedState) return;
      const requestedNode =
        requestedNodeRef.current ?? requestedSprintNode(slug);
      setState((current) => {
        if (persistedState.updatedAt > current.updatedAt) {
          return requestedNode && nodeMapRef.current.has(requestedNode)
            ? { ...persistedState, activeNodeId: requestedNode }
            : persistedState;
        }
        return current;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Initialize <html data-design="..."> from ?studio= > persisted override > manifest.request.preferredStudio
  useEffect(() => {
    const urlStudio = readUrlStudioParam();
    const persisted = getStorageAdapter().loadCourseStateSync(slug).studioOverride;
    const resolved: DesignStudio = urlStudio
      ? urlStudio
      : manifest.request.allowDynamicStudioSwitch && persisted
        ? persisted
        : manifest.request.preferredStudio;
    initializeCourseDesign(resolved);
    // Run on course slug / manifest studio settings change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, manifest.request.preferredStudio, manifest.request.allowDynamicStudioSwitch]);

  const mutateState = useCallback(
    (updater: (prev: PersistedCourseState) => PersistedCourseState) => {
      setState((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        void getStorageAdapter().saveCourseState(next);
        return next;
      });
    },
    [],
  );

  // Waits for hydration: saving earlier could overwrite newer state in SQLite.
  useEffect(() => {
    if (hydratedSlug !== slug) return;
    mutateState((prev) => {
      let next = chapterId && prev.activeChapterId !== chapterId
        ? { ...prev, activeChapterId: chapterId } : prev;
      if (evidenceMode) {
        // Legacy manual and assessed passes used the same status. Preserve
        // completion without claiming a pass unsupported by saved evidence.
        for (const node of manifest.nodes) {
          if (node.blocks.length && prev.mastery[node.id] === "mastered" &&
            lessonEvidence(node, prev, true).status !== "mastered") {
            next = { ...next, mastery: { ...next.mastery, [node.id]: "completed" } };
          }
        }
      }
      return next;
    });
  }, [chapterId, evidenceMode, hydratedSlug, manifest.nodes, mutateState, slug]);

  const handleCourseStudioChange = useCallback(
    (nextStudio: DesignStudio) => {
      setSuggestion((prev) => (prev?.targetStudio === nextStudio ? null : prev));
      mutateState((prev) => ({
        ...prev,
        studioOverride: nextStudio,
      }));
    },
    [mutateState],
  );

  const setAutoAdaptStudio = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        setSuggestion(null);
      } else {
        dismissedActivitiesRef.current.clear();
      }
      mutateState((prev) => ({
        ...prev,
        autoAdaptStudio: enabled,
      }));
    },
    [mutateState],
  );

  // Register course studio settings with top-bar DesignSystemSwitcher
  useEffect(() => {
    setCourseStudio({
      preferredStudio: manifest.request.preferredStudio,
      allowDynamicStudioSwitch: manifest.request.allowDynamicStudioSwitch,
      autoAdaptStudio: state.autoAdaptStudio,
      onToggleAutoAdapt: setAutoAdaptStudio,
      onStudioChange: handleCourseStudioChange,
    });
    return () => setCourseStudio(null);
  }, [
    handleCourseStudioChange,
    manifest.request.allowDynamicStudioSwitch,
    manifest.request.preferredStudio,
    setAutoAdaptStudio,
    setCourseStudio,
    state.autoAdaptStudio,
  ]);

  const prunedCount = useMemo(
    () => manifest.nodes.filter((n) => n.prunedByTimeBudget).length,
    [manifest.nodes],
  );

  const budgetVisibleNodes = useMemo(() => {
    const filtered = state.showPrunedNodes
      ? manifest.nodes
      : manifest.nodes.filter((n) => !n.prunedByTimeBudget);
    return filtered.length > 0 ? filtered : manifest.nodes;
  }, [manifest.nodes, state.showPrunedNodes]);

  const availableDays = useMemo(() => {
    const days = new Set<number>();
    for (const node of budgetVisibleNodes) {
      days.add(node.dayIndex);
    }
    return [...days].sort((a, b) => a - b);
  }, [budgetVisibleNodes]);

  const visibleNodes = useMemo(() => {
    if (activeDayFilter === null) return budgetVisibleNodes;
    const byDay = budgetVisibleNodes.filter(
      (n) => n.dayIndex === activeDayFilter,
    );
    return byDay.length > 0 ? byDay : budgetVisibleNodes;
  }, [activeDayFilter, budgetVisibleNodes]);

  const activeNodeId = useMemo(() => {
    if (
      state.activeNodeId &&
      visibleNodes.some((n) => n.id === state.activeNodeId)
    ) {
      return state.activeNodeId;
    }
    return visibleNodes[0]?.id ?? "";
  }, [state.activeNodeId, visibleNodes]);

  const [returnVisit, setReturnVisit] = useState<CourseRuntimeContextValue["returnVisit"]>();
  useEffect(() => {
    if (!previousVisit || hydratedSlug !== slug || !activeNodeId || returnVisit) return;
    const daysAway = Math.floor((Date.now() - previousVisit.savedAt) / 86_400_000);
    if (daysAway >= 3) {
      setReturnVisit({ nodeId: activeNodeId, previous: previousVisit, daysAway });
    }
  }, [activeNodeId, hydratedSlug, previousVisit, returnVisit, slug]);

  const setActiveNodeId = useCallback(
    (nodeId: string) => {
      onNodeSelected?.(nodeId);
      const target = nodeMap.get(nodeId);
      if (!target && onNodeSelected) return;
      setActiveView("nodes");
      if (target && activeDayFilter !== null && target.dayIndex !== activeDayFilter) {
        setActiveDayFilter(null);
      }
      mutateState((prev) => ({
        ...prev,
        activeNodeId: nodeId,
      }));
    },
    [activeDayFilter, mutateState, nodeMap, onNodeSelected],
  );

  const getNodeInitialParams = useCallback(
    (nodeId: string): Record<string, number> => {
      return initialParamsByNode.get(nodeId) ?? {};
    },
    [initialParamsByNode],
  );

  const getNodeParamSpecs = useCallback(
    (nodeId: string): Record<string, WidgetParamSpec> => {
      return paramSpecsByNode.get(nodeId) ?? {};
    },
    [paramSpecsByNode],
  );

  const getNodeParams = useCallback(
    (nodeId: string): Record<string, number> => {
      const defaults = initialParamsByNode.get(nodeId) ?? {};
      const overrides = state.widgetParams[nodeId];
      if (!overrides) return defaults;
      return { ...defaults, ...overrides };
    },
    [initialParamsByNode, state.widgetParams],
  );

  const setNodeParam = useCallback(
    (nodeId: string, name: string, value: number) => {
      const spec = paramSpecsByNode.get(nodeId)?.[name];
      const clampedValue = spec
        ? Math.min(spec.max, Math.max(spec.min, value))
        : value;
      mutateState((prev) => {
        const defaults = initialParamsByNode.get(nodeId) ?? {};
        const prevParams = prev.widgetParams[nodeId] ?? defaults;
        const nextMastery = { ...prev.mastery };
        if (!nextMastery[nodeId] || nextMastery[nodeId] === "unstarted") {
          nextMastery[nodeId] = "in-progress";
        }
        return {
          ...prev,
          mastery: nextMastery,
          widgetParams: {
            ...prev.widgetParams,
            [nodeId]: {
              ...prevParams,
              [name]: clampedValue,
            },
          },
        };
      });
    },
    [initialParamsByNode, mutateState, paramSpecsByNode],
  );

  const restoreNodeParams = useCallback(
    (nodeId: string, params: Record<string, number>) => {
      const defaults = getNodeInitialParams(nodeId);
      const specs = getNodeParamSpecs(nodeId);
      const values = { ...defaults };
      for (const key of Object.keys(defaults)) {
        const value = params[key];
        const spec = specs[key];
        if (value !== undefined && Number.isFinite(value)) {
          values[key] = spec ? Math.min(spec.max, Math.max(spec.min, value)) : value;
        }
      }
      mutateState((prev) => {
        return {
          ...prev,
          widgetParams: {
            ...prev.widgetParams,
            [nodeId]: values,
          },
        };
      });
    },
    [getNodeInitialParams, getNodeParamSpecs, mutateState],
  );

  const resetNodeParams = useCallback(
    (nodeId: string) => restoreNodeParams(nodeId, {}),
    [restoreNodeParams],
  );

  const updateLessonNotes = useCallback((key: string, patch: Partial<LessonNotes>) => {
    mutateState((prev) => ({
      ...prev,
      lessonNotes: {
        ...prev.lessonNotes,
        [key]: { ...prev.lessonNotes[key], ...patch },
      },
    }));
  }, [mutateState]);

  const withMasterySync = useCallback(
    (nodeId: string, candidate: PersistedCourseState): PersistedCourseState => {
      const node = nodeMap.get(nodeId);
      if (!node) return candidate;
      const computed = lessonEvidence(node, candidate, evidenceMode).status;
      const nextMastery = {
        ...candidate.mastery,
        [nodeId]: computed,
      };
      const nextReviews = { ...candidate.spacedReviews };
      if (
        (computed === "mastered" || computed === "pre-mastered") &&
        !nextReviews[nodeId]
      ) {
        nextReviews[nodeId] = scheduleNodeReview(nodeId);
      }
      return {
        ...candidate,
        mastery: nextMastery,
        spacedReviews: nextReviews,
      };
    },
    [nodeMap, evidenceMode],
  );

  const getRetrievalState = useCallback(
    (blockKey: string): RetrievalGateState => {
      return state.retrievalGates[blockKey] ?? defaultRetrievalState();
    },
    [state.retrievalGates],
  );

  const setRetrievalState = useCallback(
    (nodeId: string, blockKey: string, next: RetrievalGateState) => {
      mutateState((prev) =>
        withMasterySync(nodeId, {
          ...prev,
          retrievalGates: {
            ...prev.retrievalGates,
            [blockKey]: next,
          },
        }),
      );
    },
    [mutateState, withMasterySync],
  );

  const getSandboxState = useCallback(
    (blockKey: string, brokenCode: string): FaultSandboxState => {
      return state.sandboxDrafts[blockKey] ?? defaultSandboxState(brokenCode);
    },
    [state.sandboxDrafts],
  );

  const setSandboxState = useCallback(
    (nodeId: string, blockKey: string, next: FaultSandboxState) => {
      mutateState((prev) => {
        const previousRuns = prev.sandboxDrafts[blockKey]?.runCount ?? 0;
        const tracked = adaptiveMentor && !blockKey.includes("::bonus::")
          ? recordRun(prev, blockKey, previousRuns, next.runCount, next.results ?? [])
          : prev;
        return withMasterySync(nodeId, {
          ...tracked,
          sandboxDrafts: {
            ...prev.sandboxDrafts,
            [blockKey]: next,
          },
        });
      });
    },
    [adaptiveMentor, mutateState, withMasterySync],
  );

  const getTeachBackState = useCallback(
    (blockKey: string): TeachBackBlockState => {
      return state.teachBackDrafts[blockKey] ?? defaultTeachBackState();
    },
    [state.teachBackDrafts],
  );

  const setTeachBackState = useCallback(
    (nodeId: string, blockKey: string, next: TeachBackBlockState) => {
      mutateState((prev) =>
        withMasterySync(nodeId, {
          ...prev,
          teachBackDrafts: {
            ...prev.teachBackDrafts,
            [blockKey]: next,
          },
        }),
      );
    },
    [mutateState, withMasterySync],
  );

  const getWorkedExampleStep = useCallback(
    (blockKey: string): number => state.workedExampleSteps[blockKey] ?? 0,
    [state.workedExampleSteps],
  );

  const setWorkedExampleStep = useCallback(
    (nodeId: string, blockKey: string, stepIndex: number) => {
      mutateState((prev) =>
        withMasterySync(nodeId, {
          ...prev,
          workedExampleSteps: {
            ...prev.workedExampleSteps,
            [blockKey]: stepIndex,
          },
        }),
      );
    },
    [mutateState, withMasterySync],
  );

  const getExerciseSetState = useCallback(
    (blockKey: string, exercises: ExerciseItem[]): ExerciseSetState => {
      const saved = state.exerciseSets[blockKey];
      const items: ExerciseSetState["items"] = {};
      for (const ex of exercises) {
        items[ex.id] =
          saved?.items[ex.id] ?? createDefaultExerciseItemState(ex.starterCode);
      }
      const activeId =
        saved?.activeExerciseId && items[saved.activeExerciseId]
          ? saved.activeExerciseId
          : (exercises[0]?.id ?? "");
      return { activeExerciseId: activeId, items };
    },
    [state.exerciseSets],
  );

  const setExerciseSetState = useCallback(
    (nodeId: string, blockKey: string, next: ExerciseSetState) => {
      mutateState((prev) => {
        const id = next.activeExerciseId;
        const item = next.items[id];
        const previousRuns = prev.exerciseSets[blockKey]?.items[id]?.runCount ?? 0;
        const tracked = adaptiveMentor && !blockKey.includes("::bonus::") && item && previousRuns !== item.runCount
          ? recordRun(prev, `${blockKey}::${id}`, previousRuns, item.runCount,
              [...(item.visibleResults ?? []), ...(item.hiddenResults ?? [])])
          : prev;
        return withMasterySync(nodeId, {
          ...tracked,
          exerciseSets: {
            ...prev.exerciseSets,
            [blockKey]: next,
          },
        });
      });
    },
    [adaptiveMentor, mutateState, withMasterySync],
  );

  const getDesignDrillState = useCallback(
    (blockKey: string, inputs: EstimatorInput[]): DesignDrillState => {
      const saved = state.designDrills[blockKey];
      const base = createDefaultDesignDrillState(inputs);
      if (!saved) return base;
      return {
        inputValues: { ...base.inputValues, ...saved.inputValues },
        selectedOptions: { ...saved.selectedOptions },
        comparedCards: { ...saved.comparedCards },
      };
    },
    [state.designDrills],
  );

  const setDesignDrillState = useCallback(
    (nodeId: string, blockKey: string, next: DesignDrillState) => {
      mutateState((prev) =>
        withMasterySync(nodeId, {
          ...prev,
          designDrills: {
            ...prev.designDrills,
            [blockKey]: next,
          },
        }),
      );
    },
    [mutateState, withMasterySync],
  );

  const requestTutorPrompt = useCallback(
    (prompt: string, stance?: MentorStance) => {
      setPendingTutorPrompt({ prompt, stance });
      setMentorOpen(true);
    },
    [],
  );

  const clearTutorPrompt = useCallback(() => {
    setPendingTutorPrompt(null);
  }, []);

  const toggleMentor = useCallback(() => {
    setMentorOpen((prev) => !prev);
  }, []);

  const updateLearnerProfile = useCallback(
    (updater: (prev: LearnerProfile) => LearnerProfile) => {
      mutateState((prev) => {
        const nextProfile = updater(prev.learnerProfile);
        if (nextProfile === prev.learnerProfile) return prev;
        return {
          ...prev,
          learnerProfile: nextProfile,
        };
      });
    },
    [mutateState],
  );

  const getSavedBonusBlocks = useCallback(
    (nodeId: string): LessonBlock[] => state.savedBonusBlocks[nodeId] ?? [],
    [state.savedBonusBlocks],
  );

  const saveBonusBlock = useCallback(
    (nodeId: string, block: LessonBlock): boolean => {
      const validated = validateBonusExerciseBlock(block);
      if (!validated.ok) return false;
      mutateState((prev) => {
        const existing = prev.savedBonusBlocks[nodeId] ?? [];
        const nextReviews = { ...prev.spacedReviews };
        if (!nextReviews[nodeId]) {
          nextReviews[nodeId] = scheduleNodeReview(nodeId);
        }
        return {
          ...prev,
          savedBonusBlocks: {
            ...prev.savedBonusBlocks,
            [nodeId]: [...existing, validated.block],
          },
          spacedReviews: nextReviews,
        };
      });
      return true;
    },
    [mutateState],
  );

  const removeBonusBlock = useCallback(
    (nodeId: string, bonusIndex: number) => {
      mutateState((prev) => {
        const existing = prev.savedBonusBlocks[nodeId] ?? [];
        if (bonusIndex < 0 || bonusIndex >= existing.length) return prev;
        const remaining = existing.filter((_, idx) => idx !== bonusIndex);
        const nextSaved = { ...prev.savedBonusBlocks };
        if (remaining.length === 0) {
          delete nextSaved[nodeId];
        } else {
          nextSaved[nodeId] = remaining;
        }
        return {
          ...prev,
          savedBonusBlocks: nextSaved,
          retrievalGates: reindexBonusRecord(
            prev.retrievalGates,
            nodeId,
            bonusIndex,
            existing.length,
          ),
          sandboxDrafts: reindexBonusRecord(
            prev.sandboxDrafts,
            nodeId,
            bonusIndex,
            existing.length,
          ),
          teachBackDrafts: reindexBonusRecord(
            prev.teachBackDrafts,
            nodeId,
            bonusIndex,
            existing.length,
          ),
          workedExampleSteps: reindexBonusRecord(
            prev.workedExampleSteps,
            nodeId,
            bonusIndex,
            existing.length,
          ),
          exerciseSets: reindexBonusRecord(
            prev.exerciseSets,
            nodeId,
            bonusIndex,
            existing.length,
          ),
          designDrills: reindexBonusRecord(
            prev.designDrills,
            nodeId,
            bonusIndex,
            existing.length,
          ),
        };
      });
    },
    [mutateState],
  );

  const getNodeMastery = useCallback(
    (nodeId: string): NodeMasteryStatus => {
      const node = nodeMap.get(nodeId);
      if (!node) return "unstarted";
      return lessonEvidence(node, state, evidenceMode).status;
    },
    [nodeMap, state, evidenceMode],
  );

  const beginLesson = useCallback((nodeId: string) => {
    mutateState((prev) => {
      if (prev.mastery[nodeId] && prev.mastery[nodeId] !== "unstarted") return prev;
      return { ...prev, mastery: { ...prev.mastery, [nodeId]: "in-progress" } };
    });
  }, [mutateState]);

  const toggleNodeMastered = useCallback(
    (nodeId: string) => {
      mutateState((prev) => {
        const current = prev.mastery[nodeId];
        const isDone = current === "mastered" || current === "pre-mastered";
        if (evidenceMode && isDone) return prev;
        const nextStatus: NodeMasteryStatus = isDone || current === "completed"
          ? "in-progress" : evidenceMode ? "completed" : "mastered";
        const nextReviews = { ...prev.spacedReviews };
        if (nextStatus === "mastered" && !nextReviews[nodeId]) {
          nextReviews[nodeId] = scheduleNodeReview(nodeId);
        }
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            [nodeId]: nextStatus,
          },
          spacedReviews: nextReviews,
        };
      });
    },
    [mutateState, evidenceMode],
  );

  const submitCalibration = useCallback(
    (answers: Record<string, number>) => {
      const preMasteredIds: string[] = [];
      let correctCount = 0;

      for (const q of manifest.calibrationQuestions) {
        if (answers[q.id] === q.correctIndex) {
          correctCount += 1;
          preMasteredIds.push(q.unlocksNodeId);
        }
      }

      mutateState((prev) => {
        const nextMastery = { ...prev.mastery };
        const nextReviews = { ...prev.spacedReviews };
        for (const nodeId of preMasteredIds) {
          nextMastery[nodeId] = "pre-mastered";
          if (!nextReviews[nodeId]) {
            nextReviews[nodeId] = scheduleNodeReview(nodeId);
          }
        }
        // Advance activeNodeId to the first non-pre-mastered visible node if helpful
        const firstUnmastered = visibleNodes.find(
          (n) =>
            nextMastery[n.id] !== "pre-mastered" && nextMastery[n.id] !== "mastered" &&
            nextMastery[n.id] !== "completed",
        );
        return withCalibration(
          {
            ...prev,
            activeNodeId: firstUnmastered?.id ?? prev.activeNodeId,
            mastery: nextMastery,
            spacedReviews: nextReviews,
          },
          chapterId,
          { completed: true, skipped: false, answers: { ...answers } },
        );
      });

      return { correctCount, preMasteredIds };
    },
    [chapterId, manifest.calibrationQuestions, mutateState, visibleNodes],
  );

  const skipCalibration = useCallback(() => {
    setCalibrationOpen(false);
    mutateState((prev) =>
      withCalibration(prev, chapterId, {
        ...calibrationFor(prev, chapterId),
        skipped: true,
      }),
    );
  }, [chapterId, mutateState]);

  const setShowPrunedNodes = useCallback(
    (show: boolean) => {
      mutateState((prev) => ({
        ...prev,
        showPrunedNodes: show,
      }));
    },
    [mutateState],
  );

  const signalActivity = useCallback(
    (activity: CourseActivitySignal) => {
      if (!manifest.request.allowDynamicStudioSwitch || !state.autoAdaptStudio) {
        return;
      }
      if (dismissedActivitiesRef.current.has(activity)) return;
      const spec = ACTIVITY_SUGGESTIONS[activity];
      if (design === spec.targetStudio) {
        setSuggestion(null);
        return;
      }
      setSuggestion({
        activity,
        targetStudio: spec.targetStudio,
        reason: spec.reason,
      });
    },
    [design, manifest.request.allowDynamicStudioSwitch, state.autoAdaptStudio],
  );

  const acceptSuggestion = useCallback(() => {
    if (!suggestion) return;
    setDesign(suggestion.targetStudio);
    setSuggestion(null);
  }, [setDesign, suggestion]);

  const dismissSuggestion = useCallback(() => {
    if (suggestion) {
      dismissedActivitiesRef.current.add(suggestion.activity);
    }
    setSuggestion(null);
  }, [suggestion]);

  const reviewQueue = useMemo(
    () => sortReviewQueue(Object.values(state.spacedReviews)),
    [state.spacedReviews],
  );

  const dueReviewCount = useMemo(
    () => reviewQueue.filter((item) => isReviewDue(item)).length,
    [reviewQueue],
  );

  const reviewTomorrow = useCallback((nodeId: string) => {
    const now = Date.now();
    mutateState((prev) => {
      const item = prev.spacedReviews[nodeId];
      if (!item) return prev;
      const earlier = bringReviewForward(item, now);
      if (earlier === item) return prev;
      return { ...prev, spacedReviews: { ...prev.spacedReviews, [nodeId]: earlier } };
    });
  }, [mutateState]);

  const recordReviewOutcome = useCallback(
    (nodeId: string, outcome: ReviewOutcome, checked = false) => {
      mutateState((prev) => {
        const existing = prev.spacedReviews[nodeId] ?? scheduleNodeReview(nodeId);
        return {
          ...prev,
          spacedReviews: {
            ...prev.spacedReviews,
            [nodeId]: completeNodeReview(existing, outcome, undefined, checked),
          },
        };
      });
    },
    [mutateState],
  );

  const toggleCapstoneRubric = useCallback(
    (index: number) => {
      mutateState((prev) => {
        const set = new Set(prev.capstone.checkedRubricIndices);
        if (set.has(index)) {
          set.delete(index);
        } else {
          set.add(index);
        }
        return {
          ...prev,
          capstone: {
            ...prev.capstone,
            checkedRubricIndices: [...set].sort((a, b) => a - b),
          },
        };
      });
    },
    [mutateState],
  );

  const setCapstoneNotes = useCallback(
    (notes: string) => {
      mutateState((prev) => ({
        ...prev,
        capstone: {
          ...prev.capstone,
          notes,
        },
      }));
    },
    [mutateState],
  );

  const getProjectWorkspace = useCallback(
    (projectId: string): ProjectWorkspaceState =>
      state.projectWorkspaces[projectId] ?? createEmptyProjectWorkspaceState(),
    [state.projectWorkspaces],
  );

  const updateProjectWorkspace = useCallback(
    (
      projectId: string,
      updater: (prev: ProjectWorkspaceState) => ProjectWorkspaceState,
    ) => {
      mutateState((prev) => {
        const current =
          prev.projectWorkspaces[projectId] ?? createEmptyProjectWorkspaceState();
        const next = updater(current);
        if (next === current) return prev;
        return {
          ...prev,
          projectWorkspaces: {
            ...prev.projectWorkspaces,
            [projectId]: next,
          },
        };
      });
    },
    [mutateState],
  );

  const value = useMemo<CourseRuntimeContextValue>(
    () => ({
      manifest,
      hydrated: hydratedSlug === slug,
      returnVisit,
      reviewTomorrow,
      chapterId,
      calibration: calibrationFor(state, chapterId),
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
      getNodeInitialParams,
      getNodeParamSpecs,
      setNodeParam,
      resetNodeParams,
      restoreNodeParams,
      updateLessonNotes,
      getRetrievalState,
      setRetrievalState,
      getSandboxState,
      setSandboxState,
      getTeachBackState,
      setTeachBackState,
      getWorkedExampleStep,
      setWorkedExampleStep,
      getExerciseSetState,
      setExerciseSetState,
      getDesignDrillState,
      setDesignDrillState,
      pendingTutorPrompt,
      requestTutorPrompt,
      clearTutorPrompt,
      mentorOpen,
      setMentorOpen,
      toggleMentor,
      updateLearnerProfile,
      getSavedBonusBlocks,
      saveBonusBlock,
      removeBonusBlock,
      getNodeMastery,
      beginLesson,
      toggleNodeMastered,
      calibrationOpen,
      setCalibrationOpen,
      submitCalibration,
      skipCalibration,
      setShowPrunedNodes,
      setAutoAdaptStudio,
      suggestion,
      signalActivity,
      acceptSuggestion,
      dismissSuggestion,
      reviewQueue,
      dueReviewCount,
      recordReviewOutcome,
      toggleCapstoneRubric,
      setCapstoneNotes,
      getProjectWorkspace,
      updateProjectWorkspace,
    }),
    [
      acceptSuggestion,
      activeDayFilter,
      activeNodeId,
      hydratedSlug,
      returnVisit,
      reviewTomorrow,
      slug,
      activeView,
      availableDays,
      calibrationOpen,
      chapterId,
      clearTutorPrompt,
      dismissSuggestion,
      dueReviewCount,
      getDesignDrillState,
      getExerciseSetState,
      getTeachBackState,
      getNodeInitialParams,
      getNodeMastery,
      beginLesson,
      getNodeParamSpecs,
      getNodeParams,
      getProjectWorkspace,
      getRetrievalState,
      getSandboxState,
      getSavedBonusBlocks,
      getWorkedExampleStep,
      manifest,
      mentorOpen,
      pendingTutorPrompt,
      prunedCount,
      recordReviewOutcome,
      removeBonusBlock,
      requestTutorPrompt,
      resetNodeParams,
      restoreNodeParams,
      updateLessonNotes,
      reviewQueue,
      saveBonusBlock,
      setActiveNodeId,
      setAutoAdaptStudio,
      setCapstoneNotes,
      setDesignDrillState,
      setExerciseSetState,
      setTeachBackState,
      setNodeParam,
      setRetrievalState,
      setSandboxState,
      setShowPrunedNodes,
      setWorkedExampleStep,
      signalActivity,
      skipCalibration,
      state,
      submitCalibration,
      suggestion,
      toggleCapstoneRubric,
      toggleMentor,
      toggleNodeMastered,
      updateLearnerProfile,
      updateProjectWorkspace,
      visibleNodes,
    ],
  );

  return (
    <CourseRuntimeContext.Provider value={value}>
      {children}
    </CourseRuntimeContext.Provider>
  );
}

export function useCourseRuntime(): CourseRuntimeContextValue {
  const ctx = useContext(CourseRuntimeContext);
  if (!ctx) {
    throw new Error("useCourseRuntime must be used inside CourseRuntimeProvider");
  }
  return ctx;
}
