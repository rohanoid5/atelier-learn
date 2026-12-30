import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CourseManifest } from "@atelier/schema";
import { ParameterBar, SimulationFrame } from "@atelier/ui-primitives";
import { App } from "../App";
import { EMPTY_FLAG_STATE, initializeFlags } from "../flags";
import { readClock, saveSession } from "./studySession";
import { loadCourseStateSync } from "./persistence";
import {
  setCourseRegistrySource,
  type CourseWidgetProps,
} from "./courseRegistry";
import {
  buildProgressBackupBundle,
  importProgressBackupJson,
} from "./progressBackup";
import { normalizeGitHubRepoInput } from "../pages/new/NewCoursePage";
import { validateBonusExerciseBlock } from "../pages/course/nodeTutor";
import {
  bringReviewForward,
  completeNodeReview,
  extractRecallChallenge,
  isReviewDue,
  scheduleNodeReview,
} from "./spacedReview";
import {
  BetaPosteriorExplorer,
  betaQuantile,
  computeBayesianDecisionMetrics,
  regularizedBeta,
} from "../../../../courses/bayesian-ab-testing/widgets/BetaPosteriorExplorer";
import { TokenBucketVsSlidingLogSim } from "../../../../courses/distributed-rate-limiting/widgets/TokenBucketVsSlidingLogSim";

function MockPartitionWidget({
  params,
  setParam,
  resetParams,
  caption,
}: CourseWidgetProps) {
  const partitions = params.partitions ?? 6;
  const replication = params.replicationFactor ?? 3;
  return (
    <SimulationFrame
      title="Partition Ring Visualizer"
      caption={caption}
      onReset={resetParams}
      controls={
        <ParameterBar
          parameters={[
            {
              id: "partitions",
              label: "Partitions",
              value: partitions,
              min: 1,
              max: 32,
              step: 1,
              showSlider: true,
              onChange: (v) => setParam("partitions", v),
            },
          ]}
          readouts={[
            {
              label: "Total Replicas",
              value: `${partitions * replication}`,
              tone: "accent",
            },
          ]}
        />
      }
    >
      <div data-testid="mock-widget-readout">
        RING partitions={partitions} rf={replication}
      </div>
    </SimulationFrame>
  );
}

function buildTestManifest(
  overrides?: Partial<CourseManifest["request"]>,
): CourseManifest {
  return {
    version: "1.0",
    compiledAt: "2026-12-17T10:00:00Z",
    request: {
      slug: "kafka-internals",
      format: "sprint",
      topic: "Kafka Replication & Consumer Groups",
      goal: "on-call-readiness",
      timeBudget: { days: 3, minutesPerDay: 45 },
      priorKnowledge: "intermediate",
      modeWeights: {
        explorable: 30,
        "active-recall": 20,
        "deliberate-practice": 20,
        "teach-back": 15,
        "skip-what-you-know": 10,
        "real-world-practice": 5,
      },
      sources: {
        useWebSearch: true,
        useContext7: true,
        confluenceSpaces: [],
        jiraProjects: [],
        slackChannels: [],
        githubRepos: [],
        localPaths: [],
      },
      preferredStudio: "editorial",
      allowDynamicStudioSwitch: true,
      ...overrides,
    },
    citations: [
      {
        id: "cit-old",
        sourceType: "confluence",
        title: "2024 Broker Runbook (min.insync.replicas=1)",
        timestamp: "2024-02-01T00:00:00Z",
        status: "superseded-by-newer",
      },
      {
        id: "cit-new",
        sourceType: "slack",
        title: "Slack #inc-910: Require min.insync.replicas=2 with acks=all",
        timestamp: "2026-11-12T18:30:00Z",
        status: "tribal-override",
        conflictNote: "Overrides 2024 runbook after unclean leader election.",
      },
    ],
    calibrationQuestions: [
      {
        id: "cal-1",
        unlocksNodeId: "partitions-log",
        question: "What guarantees strict message ordering in Kafka?",
        options: [
          "Global topic clock",
          "Single partition append-only log",
          "Consumer group coordinator",
        ],
        correctIndex: 1,
      },
      {
        id: "cal-2",
        unlocksNodeId: "isr-quorum",
        question: "Which setting prevents data loss when a leader fails?",
        options: ["acks=0", "acks=1", "acks=all with min.insync.replicas=2"],
        correctIndex: 2,
      },
      {
        id: "cal-3",
        unlocksNodeId: "rebalance-protocol",
        question: "Which assignor avoids stop-the-world pauses during rebalance?",
        options: [
          "RangeAssignor",
          "CooperativeStickyAssignor",
          "RoundRobinAssignor",
        ],
        correctIndex: 1,
      },
    ],
    nodes: [
      {
        id: "partitions-log",
        title: "Partitioned Commit Log",
        dayIndex: 1,
        estimatedMinutes: 25,
        prerequisites: [],
        prunedByTimeBudget: false,
        activeModes: ["explorable", "active-recall", "deliberate-practice", "teach-back"],
        position: { x: 40, y: 120 },
        blocks: [
          {
            kind: "retrieval-gate",
            modeOrigin: "active-recall",
            timing: "pre-test",
            prompt: "When a topic has 6 partitions, how many consumers in one group can read concurrently?",
            options: [
              {
                id: "a",
                label: "At most 6 active consumers",
                diagnosticFeedback: "Correct: each partition maps to at most one consumer per group.",
              },
              {
                id: "b",
                label: "Unlimited consumers share every partition",
                diagnosticFeedback: "Misconception: extra consumers sit idle.",
              },
            ],
            correctOptionId: "a",
          },
          {
            kind: "prose",
            markdown:
              "Scaling to {{scrub:partitions}} partitions with replication factor {{scrub:replicationFactor}} spreads leader IO across brokers.",
            citationIds: ["cit-new"],
          },
          {
            kind: "interactive-widget",
            modeOrigin: "explorable",
            widgetComponent: "PartitionRingWidget",
            caption: "Live partition & replica ring",
            initialParams: { partitions: 6, replicationFactor: 3 },
          },
          {
            kind: "fault-sandbox",
            modeOrigin: "deliberate-practice",
            runtime: "json-payload",
            scenarioTitle: "Fix unsafe broker durability config",
            brokenCode: '{\n  "acks": "1",\n  "minInsyncReplicas": 1\n}',
            hintLadder: [
              "Symptom: acknowledged writes vanish on leader failover.",
              "Invariant: acks=all requires quorum confirmation across ISR.",
              "Fix: set acks to all and minInsyncReplicas to 2.",
            ],
            assertionsDescription: "Ensure valid JSON diverging from unsafe acks=1 baseline.",
          },
          {
            kind: "teach-back-challenge",
            modeOrigin: "teach-back",
            persona: "Skeptical Staff SRE",
            openingChallenge: "Why not just set partitions to 500 on day one?",
            edgeCaseProbes: [
              "What happens to controller leader election latency on broker restart?",
              "How does open file descriptor count scale per broker?",
            ],
            rubricKeyPoints: [
              "Mentions controller metadata and election overhead",
              "Mentions memory/file-handle footprint per partition",
            ],
          },
        ],
      },
      {
        id: "isr-quorum",
        title: "ISR Quorum & Leader Failover",
        dayIndex: 2,
        estimatedMinutes: 30,
        prerequisites: ["partitions-log"],
        prunedByTimeBudget: false,
        activeModes: ["active-recall", "deliberate-practice"],
        position: { x: 400, y: 120 },
        blocks: [
          {
            kind: "prose",
            markdown: "Followers replicate from the leader and stay inside the ISR while lag remains bounded.",
            citationIds: ["cit-old", "cit-new"],
          },
        ],
      },
      {
        id: "rebalance-protocol",
        title: "Cooperative Rebalance Protocol",
        dayIndex: 3,
        estimatedMinutes: 25,
        prerequisites: ["isr-quorum"],
        prunedByTimeBudget: false,
        activeModes: ["real-world-practice"],
        position: { x: 760, y: 120 },
        blocks: [
          {
            kind: "prose",
            markdown: "Incremental cooperative rebalancing revokes only moving partitions.",
            citationIds: [],
          },
        ],
      },
      {
        id: "tiered-storage-deep-dive",
        title: "Tiered Storage Segment Offloading",
        dayIndex: 3,
        estimatedMinutes: 40,
        prerequisites: ["partitions-log"],
        prunedByTimeBudget: true,
        pruneReason: "Deferred to stay within the 3d × 45m budget.",
        activeModes: ["explorable"],
        position: { x: 400, y: 340 },
        blocks: [
          {
            kind: "prose",
            markdown: "Cold segments stream to object storage while hot tails stay on NVMe.",
            citationIds: [],
          },
        ],
      },
    ],
    capstone: {
      title: "Zero-Data-Loss Broker Failover Drill",
      brief: "Configure a 3-broker cluster, kill a partition leader mid-write, and verify zero acknowledged message loss.",
      estimatedMinutes: 35,
      evaluationRubric: [
        "Producer configured with acks=all and idempotence enabled",
        "Topic enforces min.insync.replicas=2 with unclean leader election disabled",
        "Failover produces zero gaps in monotonic sequence verification",
      ],
    },
  };
}

describe("Multi-Studio Course Runtime Player (/course/:slug)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.dataset.design = "editorial";
    document.documentElement.dataset.mode = "light";
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    setCourseRegistrySource({
      manifests: {
        "../../../../courses/kafka-internals/manifest.json": buildTestManifest(),
      },
      widgets: {
        "../../../../courses/kafka-internals/widgets/PartitionRingWidget.tsx": async () => ({
          PartitionRingWidget: MockPartitionWidget,
        }),
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    initializeFlags("stable", EMPTY_FLAG_STATE);
    setCourseRegistrySource(null);
    vi.unstubAllGlobals();
  });

  it("keeps exploration open and separates guide recall and reflection from graded work", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    window.history.replaceState(null, "", "/course/kafka-internals?studio=instrument");
    render(<App />);
    await screen.findByTestId("mock-widget-readout");
    expect(screen.queryByTestId("calibration-panel")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip what I know" }));
    expect(screen.getByTestId("calibration-panel")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Skip calibration" }));
    expect(screen.queryByLabelText(/Extra lessons/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Lesson tools" }));
    expect(screen.getByLabelText(/Extra lessons/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Run Assertions" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Guide me" }));
    fireEvent.click(screen.getByRole("button", { name: "Next: Intuition" }));
    fireEvent.change(screen.getByLabelText("Lesson step"), {
      target: { value: "partitions-log::reflect" },
    });
    fireEvent.change(screen.getByLabelText("My reflection"), {
      target: { value: "Extra consumers can be idle." },
    });
    fireEvent.keyDown(window, { key: "1" });
    expect(screen.getByLabelText("My reflection")).toHaveValue("Extra consumers can be idle.");
    fireEvent.click(screen.getByRole("button", { name: "Next: Recall" }));
    const recall = screen.getByRole("region", { name: "Interleaved recall check" });
    fireEvent.click(within(recall).getByRole("button", { name: /At most 6 active/ }));
    expect(loadCourseStateSync("kafka-internals").retrievalGates).toEqual({});
    expect(loadCourseStateSync("kafka-internals").spacedReviews).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: "Finish guide" }));
    expect(screen.queryByLabelText("Lesson step")).not.toBeInTheDocument();
    await screen.findByTestId("mock-widget-readout");
  });

  it("compares live readouts and restores saved settings and notes from a progress backup", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    window.history.replaceState(null, "", "/course/kafka-internals?studio=instrument");
    render(<App />);
    await screen.findByTestId("mock-widget-readout");
    fireEvent.click(screen.getByText("Try an experiment"));
    fireEvent.click(screen.getByRole("button", { name: "It will stay the same" }));
    fireEvent.change(screen.getByRole("slider", { name: "Partitions slider" }), { target: { value: "8" } });
    const table = screen.getByRole("table", { name: "Simulation comparison" });
    expect(within(table).getByText("18")).toBeVisible();
    expect(within(table).getByText("24")).toBeVisible();
    expect(screen.getByText(/differed from your prediction/)).toBeVisible();
    expect(screen.getByText(/Move Partitions one step back/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Restore starting values" }));
    expect(screen.getByTestId("mock-widget-readout")).toHaveTextContent("partitions=6");
    expect(screen.queryByText(/Test your prediction/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider", { name: "Partitions slider" }), { target: { value: "8" } });
    fireEvent.change(screen.getByLabelText("What explains the difference?"), {
      target: { value: "Three replicas for each new partition." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save comparison" }));
    const backup = await buildProgressBackupBundle(["kafka-internals"]);
    cleanup();
    window.localStorage.clear();
    await importProgressBackupJson(JSON.stringify(backup));
    render(<App />);
    await screen.findByTestId("mock-widget-readout");
    fireEvent.click(screen.getByText(/Try an experiment · 1 saved/));
    fireEvent.click(screen.getByText(/Comparison 1/));
    expect(screen.getByText(/Three replicas for each new partition/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Restore before" }));
    expect(screen.getByTestId("mock-widget-readout")).toHaveTextContent("partitions=6");
    fireEvent.click(screen.getByRole("button", { name: "Restore after" }));
    expect(screen.getByTestId("mock-widget-readout")).toHaveTextContent("partitions=8");
    fireEvent.click(screen.getByRole("button", { name: "Remove comparison" }));
    expect(screen.queryByText(/Comparison 1/)).not.toBeInTheDocument();
  });

  it("offers a return recap after three days and lets the learner dismiss or restore it", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    saveSession("kafka-internals", {
      nodeId: "partitions-log", savedAt: Date.now() - 4 * 86_400_000, offset: 0, design: "instrument",
    });
    window.history.replaceState(null, "", "/course/kafka-internals?studio=instrument");
    render(<App />);
    await screen.findByTestId("mock-widget-readout");
    expect(await screen.findByText(/Welcome back · 4 days away/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Dismiss Welcome back/ }));
    expect(screen.queryByText(/Welcome back/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("mentor-toggle-btn"));
    fireEvent.click(screen.getByTestId("mentor-memory-toggle"));
    fireEvent.click(screen.getByRole("button", { name: "Restore dismissed tips" }));
    expect(screen.getByText(/Welcome back · 4 days away/)).toBeVisible();
  });

  it("resumes the selected unfinished Sprint lesson, not the first unfinished lesson", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ courses: [] }))));
    window.history.replaceState(null, "", "/course/kafka-internals?studio=instrument");
    render(<App />);
    await screen.findByRole("heading", { name: "Partitioned Commit Log" });
    fireEvent.keyDown(window, { key: "j" });
    await screen.findByRole("heading", { name: "ISR Quorum & Leader Failover" });
    fireEvent.click(screen.getByRole("link", { name: /Courses/ }));
    const card = await screen.findByTestId("home-up-next");
    expect(card).toHaveTextContent("ISR Quorum & Leader Failover");
    expect(screen.getByText("Library tools & statistics").closest("details")).not.toHaveAttribute("open");
    fireEvent.change(within(card).getByRole("combobox"), { target: { value: "10" } });
    expect(card).toHaveTextContent("10m · ISR Quorum & Leader Failover (continue next session)");
    fireEvent.click(within(card).getByRole("link", { name: /Resume session · 10m/ }));
    expect(await screen.findByTestId("session-timer")).toHaveTextContent("00:00 / 10m");
    expect(new URLSearchParams(window.location.search).get("node")).toBe("isr-quorum");
  });

  it("separates completed study plans from mastery and keeps upcoming reviews accessible", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      courses: [{ slug: "draft", topic: "Draft lesson", hasRequest: true, hasManifest: false }],
    }))));
    window.localStorage.setItem("atelier.course.runtime.v1.kafka-internals", JSON.stringify({
      updatedAt: new Date().toISOString(),
      mastery: {
        "partitions-log": "mastered", "isr-quorum": "completed", "rebalance-protocol": "completed",
      },
      spacedReviews: { "partitions-log": scheduleNodeReview("partitions-log") },
    }));
    window.history.replaceState(null, "", "/");
    render(<App />);
    const reviews = await screen.findByTestId("home-review-queue");
    expect(within(reviews).queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(within(reviews).getByRole("button", { name: "Show all reviews" }));
    expect(within(reviews).getByRole("link")).toHaveAttribute("href", "/course/kafka-internals?review=partitions-log");
    fireEvent.click(await screen.findByRole("button", { name: "Completed" }));
    expect(screen.getByTestId("studio-course-kafka-internals")).toHaveTextContent("01/03");
    expect(screen.queryByTestId("studio-course-draft")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Drafts" }));
    expect(screen.getByTestId("studio-course-draft")).toBeVisible();
    expect(screen.queryByTestId("studio-course-kafka-internals")).not.toBeInTheDocument();
  });

  it("flushes a recent scroll on exit and restores it only for the matching lesson", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    const path = "/course/kafka-internals?studio=instrument&node=isr-quorum";
    window.history.replaceState(null, "", path);
    render(<App />);
    await screen.findByRole("heading", { name: "ISR Quorum & Leader Failover" });
    vi.stubGlobal("scrollY", 362);
    fireEvent.scroll(document);
    cleanup();
    vi.stubGlobal("scrollY", 0);
    window.history.replaceState(null, "", "/course/kafka-internals?studio=instrument");
    render(<App />);
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 362));
    cleanup();
    vi.mocked(window.scrollTo).mockClear();
    window.history.replaceState(null, "", "/course/kafka-internals?studio=instrument&node=partitions-log");
    render(<App />);
    await screen.findByRole("heading", { name: "Partitioned Commit Log" });
    expect(window.scrollTo).not.toHaveBeenCalledWith(0, 362);
  });

  it("pauses when hidden, caps study time and leaves lessons accessible at the limit", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    const slug = "kafka-internals";
    saveSession(slug, { ...readClock(slug, 45), elapsed: 2697 });
    window.history.replaceState(null, "", `/course/${slug}?studio=instrument`);
    render(<App />);
    const timer = await screen.findByTestId("session-timer");
    expect(timer).toHaveTextContent("44:57 / 45m");
    vi.useFakeTimers();
    fireEvent.click(within(timer).getByTitle("Start daily study timer"));
    act(() => vi.advanceTimersByTime(1000));
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    try {
      fireEvent(document, new Event("visibilitychange"));
      act(() => vi.advanceTimersByTime(5000));
      expect(timer).toHaveTextContent("44:58 / 45m");
      expect(readClock(slug, 45).elapsed).toBe(2698);
    } finally {
      hidden.mockRestore();
    }
    fireEvent.click(within(timer).getByTitle("Start daily study timer"));
    act(() => vi.advanceTimersByTime(10000));
    expect(timer).toHaveTextContent("Done for today");
    expect(readClock(slug, 45).elapsed).toBe(2700);
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByRole("heading", { name: "ISR Quorum & Leader Failover" })).toBeVisible();
  });

  it("initializes studio from preferredStudio, allows ?studio= override, and locks when allowDynamicStudioSwitch is false", async () => {
    setCourseRegistrySource({
      manifests: {
        "../../../../courses/kafka-internals/manifest.json": buildTestManifest({
          preferredStudio: "instrument",
          allowDynamicStudioSwitch: false,
        }),
      },
      widgets: {},
    });

    window.history.replaceState(null, "", "/course/kafka-internals");
    render(<App />);
    expect(document.documentElement.dataset.design).toBe("instrument");
    await screen.findByText(/Live parameter telemetry synchronized with prose/i);

    // Hotkey 3 is ignored when allowDynamicStudioSwitch is false
    fireEvent.keyDown(window, { key: "3" });
    expect(document.documentElement.dataset.design).toBe("instrument");

    // Light/dark hotkey D still works
    fireEvent.keyDown(window, { key: "d" });
    expect(document.documentElement.dataset.mode).toBe("dark");

    // Explicit ?studio=spatial overrides initial design
    cleanup();
    window.history.replaceState(
      null,
      "",
      "/course/kafka-internals?studio=spatial",
    );
    render(<App />);
    expect(document.documentElement.dataset.design).toBe("spatial");
    await screen.findByText(/Live parameter telemetry synchronized with prose/i);
  });

  it("preserves 100% of live scrub/widget params, RetrievalGate answers, FaultSandbox drafts, and teach-back state across Editorial -> Instrument -> Spatial switches", async () => {
    window.history.replaceState(null, "", "/course/kafka-internals");
    render(<App />);

    // Skip calibration to focus directly on the lesson blocks
    fireEvent.click(screen.getByRole("button", { name: "Skip calibration" }));

    // Wait for lazy-loaded custom TSX widget
    expect(await screen.findByTestId("mock-widget-readout")).toHaveTextContent(
      "RING partitions=6 rf=3",
    );

    // 1. Scrub inline {{scrub:partitions}} in prose -> updates custom widget live
    const proseScrub = screen.getByRole("spinbutton", { name: "partitions" });
    fireEvent.keyDown(proseScrub, { key: "ArrowUp" });
    fireEvent.keyDown(proseScrub, { key: "ArrowUp" });
    expect(proseScrub).toHaveAttribute("aria-valuenow", "8");
    expect(screen.getByTestId("mock-widget-readout")).toHaveTextContent(
      "RING partitions=8 rf=3",
    );

    // 2. Answer RetrievalGate
    fireEvent.click(screen.getByRole("button", { name: /At most 6 active consumers/ }));
    expect(screen.getByText(/Verified Retrieval/i)).toBeInTheDocument();

    // 3. Edit FaultSandbox draft, reveal hint 1, and run assertions
    const editor = screen.getByLabelText(/Fix unsafe broker durability config code editor/i);
    const patchedJson = '{\n  "acks": "all",\n  "minInsyncReplicas": 2\n}';
    fireEvent.change(editor, { target: { value: patchedJson } });
    fireEvent.click(screen.getByRole("button", { name: /Reveal Hint \(1\/3\)/i }));
    fireEvent.click(screen.getByRole("button", { name: "Run Assertions" }));
    expect(screen.getByText(/2\/2 PASS/)).toBeInTheDocument();

    // 4. Fill the teach-back explanation and check first rubric point
    fireEvent.change(screen.getByLabelText("Your plain-language explanation"), {
      target: { value: "Too many partitions slow down controller failovers." },
    });
    fireEvent.click(
      screen.getByLabelText("Mentions controller metadata and election overhead"),
    );

    // Switch Editorial (1) -> Instrument (2)
    fireEvent.keyDown(window, { key: "2" });
    expect(document.documentElement.dataset.design).toBe("instrument");
    expect(await screen.findByTestId("mock-widget-readout")).toHaveTextContent(
      "RING partitions=8 rf=3",
    );
    expect(screen.getByText(/Verified Retrieval/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/Fix unsafe broker durability config code editor/i),
    ).toHaveValue(patchedJson);
    expect(screen.getByText(/Hint Ladder · 1\/3 Revealed/)).toBeInTheDocument();
    expect(screen.getByText(/2\/2 PASS/)).toBeInTheDocument();
    expect(screen.getByLabelText("Your plain-language explanation")).toHaveValue(
      "Too many partitions slow down controller failovers.",
    );

    // Switch Instrument (2) -> Spatial (3)
    fireEvent.keyDown(window, { key: "3" });
    expect(document.documentElement.dataset.design).toBe("spatial");
    expect(await screen.findByTestId("mock-widget-readout")).toHaveTextContent(
      "RING partitions=8 rf=3",
    );
    expect(
      screen.getByLabelText(/Fix unsafe broker durability config code editor/i),
    ).toHaveValue(patchedJson);
    expect(screen.getByText(/Verified Retrieval/i)).toBeInTheDocument();

    // Switch back to Editorial (1) and assert persistence across full remount
    fireEvent.keyDown(window, { key: "1" });
    expect(document.documentElement.dataset.design).toBe("editorial");

    cleanup();
    window.history.replaceState(null, "", "/course/kafka-internals");
    render(<App />);
    expect(await screen.findByTestId("mock-widget-readout")).toHaveTextContent(
      "RING partitions=8 rf=3",
    );
    expect(
      screen.getByLabelText(/Fix unsafe broker durability config code editor/i),
    ).toHaveValue(patchedJson);
  });

  it("opens the Studio Pros/Cons popover and triggers Auto-Adapt jumps for FaultSandbox and DAG Map", async () => {
    window.history.replaceState(null, "", "/course/kafka-internals");
    render(<App />);
    await screen.findByTestId("mock-widget-readout");
    fireEvent.click(screen.getByRole("button", { name: "Skip calibration" }));

    // Open Pros/Cons popover and enable Auto-Adapt Studio to Activity
    fireEvent.click(screen.getByRole("button", { name: "Pros/Cons" }));
    expect(
      screen.getByRole("dialog", { name: "Studio Pros/Cons & Switch" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Lowest cognitive load for dense reading/i),
    ).toBeInTheDocument();

    const adaptToggle = screen.getByLabelText(/Auto-Adapt Studio to Activity/i);
    fireEvent.click(adaptToggle);
    expect(adaptToggle).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Close studio guide" }));

    // Focusing FaultSandbox while in Editorial offers a one-click jump to Precision Instrument
    const editor = screen.getByLabelText(/Fix unsafe broker durability config code editor/i);
    fireEvent.focus(editor);
    const jumpInstrument = screen.getByRole("button", {
      name: "Jump to Precision Instrument",
    });
    fireEvent.click(jumpInstrument);
    expect(document.documentElement.dataset.design).toBe("instrument");
    await screen.findByTestId("mock-widget-readout");

    // Opening the Prerequisite Map while in Instrument offers one-click jump to Spatial Studio
    fireEvent.click(screen.getByRole("button", { name: "Prerequisite Map" }));
    expect(screen.getByTestId("dag-map-drawer")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Jump to Spatial Studio" }),
    );
    expect(document.documentElement.dataset.design).toBe("spatial");
    await screen.findByTestId("mock-widget-readout");
  });

  it("runs 3-question calibration to pre-master nodes, toggles prunedByTimeBudget nodes, renders Capstone rubric, and tracks 3/7/21-day Spaced Review", async () => {
    window.history.replaceState(null, "", "/course/kafka-internals");
    render(<App />);

    // Complete 3 calibration questions (2 correct -> pre-master partitions-log & isr-quorum)
    fireEvent.click(screen.getByLabelText("Single partition append-only log"));
    fireEvent.click(
      screen.getByLabelText("acks=all with min.insync.replicas=2"),
    );
    fireEvent.click(screen.getByLabelText("RangeAssignor"));
    fireEvent.click(screen.getByRole("button", { name: "Apply Calibration" }));

    expect(screen.getByText(/Calibration complete: 2\/3 verified/i)).toBeInTheDocument();
    expect(screen.getByText(/min saved from your/i)).toBeInTheDocument();
    expect(screen.getByText(/MASTERY 02\/03/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start Study Path" }));

    // Pruned node is hidden until toggled on
    expect(
      screen.queryByRole("heading", { name: "Tiered Storage Segment Offloading" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Optional pruned \(1\)/i));
    expect(
      screen.getByRole("heading", { name: "Tiered Storage Segment Offloading" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Deferred to stay within the 3d × 45m budget/i),
    ).toBeInTheDocument();

    // Open Spaced Review drawer and verify 2 pre-mastered nodes are queued at 3d cycle
    fireEvent.click(screen.getByRole("button", { name: /Spaced Review \(2\)/ }));
    expect(screen.getByTestId("spaced-review-drawer")).toBeInTheDocument();
    const recallButtons = screen.getAllByRole("button", {
      name: /Recalled \(\+next cycle\)/,
    });
    expect(recallButtons).toHaveLength(2);
    fireEvent.click(recallButtons[0]!);
    expect(screen.getByText(/7d cycle/)).toBeInTheDocument();

    // Switch to Capstone Rubric view and check a rubric criterion
    fireEvent.click(screen.getByRole("button", { name: "Capstone Rubric" }));
    expect(
      screen.getByRole("heading", { name: "Zero-Data-Loss Broker Failover Drill" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByLabelText(
        /Producer configured with acks=all and idempotence enabled/,
      ),
    );
    expect(screen.getByText("01/03 CRITERIA MET")).toBeInTheDocument();

    // Verify HomePage lists and links to the compiled course
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ courses: [] }), { status: 200 })),
    );
    fireEvent.click(screen.getByRole("link", { name: "← Courses" }));
    expect(
      await screen.findByRole("link", {
        name: "Kafka Replication & Consumer Groups",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "kafka-internals" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Open studio →" }));
    await waitFor(() =>
      expect(window.location.pathname).toBe("/course/kafka-internals"),
    );
  });

  it("advances 3/7/21-day spaced review schedule deterministically and resets on reinforce", () => {
    const start = "2026-12-01T00:00:00.000Z";
    const s0 = scheduleNodeReview("n1", start);
    expect(s0.stage).toBe(0);
    expect(s0.intervalDays).toBe(3);
    expect(s0.nextReviewAt).toBe("2026-12-04T00:00:00.000Z");
    expect(isReviewDue(s0, Date.parse("2026-12-03T12:00:00.000Z"))).toBe(false);
    expect(isReviewDue(s0, Date.parse("2026-12-04T00:00:00.000Z"))).toBe(true);

    const s1 = completeNodeReview(s0, "pass", "2026-12-04T00:00:00.000Z");
    expect(s1.stage).toBe(1);
    expect(s1.intervalDays).toBe(7);
    expect(s1.nextReviewAt).toBe("2026-12-11T00:00:00.000Z");

    const s2 = completeNodeReview(s1, "pass", "2026-12-11T00:00:00.000Z");
    expect(s2.stage).toBe(2);
    expect(s2.intervalDays).toBe(21);
    expect(s2.nextReviewAt).toBe("2027-01-01T00:00:00.000Z");

    const reinforced = completeNodeReview(
      s2,
      "reinforce",
      "2027-01-01T00:00:00.000Z",
    );
    expect(reinforced.stage).toBe(0);
    expect(reinforced.intervalDays).toBe(3);
    expect(reinforced.nextReviewAt).toBe("2027-01-04T00:00:00.000Z");

    const graduated = completeNodeReview(s2, "pass", "2027-01-01T00:00:00.000Z");
    expect(graduated.stage).toBe(3);
    expect(graduated.intervalDays).toBeNull();
    expect(graduated.nextReviewAt).toBeNull();
  });

  it("distinguishes a passed delayed check from an early or self-reported review", () => {
    const review = scheduleNodeReview("lesson", "2026-12-01T00:00:00Z");
    const due = "2026-12-04T00:00:00Z";
    const early = "2026-12-02T00:00:00Z";
    expect(completeNodeReview(review, "pass", due, true).history[0]?.verified).toBe(true);
    expect(completeNodeReview(review, "pass", early, true).history[0]?.verified).toBeUndefined();
    expect(completeNodeReview(review, "pass", due).history[0]?.verified).toBeUndefined();
  });

  it("never postpones imminent or overdue reviews and does not revive graduated reviews", () => {
    const review = scheduleNodeReview("lesson", "2026-12-01T00:00:00Z");
    const now = Date.parse("2026-12-02T00:00:00Z");
    expect(bringReviewForward(review, now)).toEqual({
      ...review, nextReviewAt: "2026-12-03T00:00:00.000Z",
    });
    expect(bringReviewForward(review, Date.parse("2026-12-03T12:00:00Z"))).toBe(review);
    expect(bringReviewForward(review, Date.parse("2026-12-05T12:00:00Z"))).toBe(review);
    const graduated = completeNodeReview({ ...review, stage: 2 }, "pass");
    expect(bringReviewForward(graduated, now)).toBe(graduated);
  });

  it("keeps a legacy manual pass as completion rather than verified mastery", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    window.localStorage.setItem("atelier.course.runtime.v1.kafka-internals", JSON.stringify({
      mastery: { "partitions-log": "mastered", "isr-quorum": "pre-mastered" },
      updatedAt: new Date().toISOString(),
    }));
    window.history.replaceState(null, "", "/course/kafka-internals?studio=editorial");
    render(<App />);
    expect(await screen.findByText("Completed manually")).toBeVisible();
    expect(screen.getByText("Demonstrated by calibration")).toBeVisible();
    expect(screen.getByText(/MASTERY 01\/03/)).toBeVisible();
    await screen.findByTestId("mock-widget-readout");
  });

  it("renders Spatial node provenance override badges and [OVR] inline chips", async () => {
    window.history.replaceState(null, "", "/course/kafka-internals?studio=spatial");
    render(<App />);

    await screen.findByTestId("mock-widget-readout");
    expect(screen.getAllByText(/OVR · 2/).length).toBeGreaterThan(0);
    expect(screen.getByText("[OVR]")).toBeInTheDocument();
  });

  it("renders interactive widgets inline between authored prose paragraphs in Editorial Lab", async () => {
    const manifest = buildTestManifest();
    manifest.nodes = [
      {
        ...manifest.nodes[0]!,
        blocks: [
          {
            kind: "prose",
            markdown: "INTRO_PARAGRAPH_BEFORE_WIDGET",
            citationIds: ["cit-2024"],
          },
          {
            kind: "interactive-widget",
            modeOrigin: "explorable",
            widgetComponent: "MockPartitionWidget",
            caption: "Inline breakout widget",
            initialParams: { partitions: 6, rf: 3 },
          },
          {
            kind: "prose",
            markdown: "FOLLOWUP_PARAGRAPH_AFTER_WIDGET",
            citationIds: ["cit-2026"],
          },
        ],
      },
    ];

    setCourseRegistrySource({
      manifests: {
        "../../../../courses/kafka-internals/manifest.json": manifest,
      },
      widgets: {
        "../../../../courses/kafka-internals/widgets/MockPartitionWidget.tsx":
          async () => ({ MockPartitionWidget }),
      },
    });

    window.history.replaceState(null, "", "/course/kafka-internals?studio=editorial");
    render(<App />);

    const intro = screen.getByText("INTRO_PARAGRAPH_BEFORE_WIDGET");
    const widget = await screen.findByTestId("mock-widget-readout");
    const followup = screen.getByText("FOLLOWUP_PARAGRAPH_AFTER_WIDGET");

    // Verify authored DOM sequence: intro -> widget -> followup
    expect(
      intro.compareDocumentPosition(widget) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      widget.compareDocumentPosition(followup) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders TokenBucketVsSlidingLogSim and BetaPosteriorExplorer cleanly with exact Bayesian decision math", () => {
    const onSetParam = vi.fn();
    render(
      <TokenBucketVsSlidingLogSim
        params={{ burstCapacity: 12, refillRate: 4, windowSec: 4, spikeIntensity: 14 }}
        setParam={onSetParam}
        resetParams={vi.fn()}
        initialParams={{ burstCapacity: 12, refillRate: 4, windowSec: 4, spikeIntensity: 14 }}
        caption="Rate limiter comparison"
      />,
    );
    expect(
      screen.getByRole("img", { name: /Token Bucket and Sliding Window Log/i }),
    ).toBeInTheDocument();

    // Verify Beta CDF/quantile inversion & exact expected-loss conservation: L(A) - L(B) = mean(B) - mean(A)
    const aA = 42;
    const bA = 378;
    const aB = 56;
    const bB = 364;
    const q025 = betaQuantile(0.025, aB, bB);
    const q975 = betaQuantile(0.975, aB, bB);
    expect(regularizedBeta(q025, aB, bB)).toBeCloseTo(0.025, 3);
    expect(regularizedBeta(q975, aB, bB)).toBeCloseTo(0.975, 3);

    const metrics = computeBayesianDecisionMetrics(aA, bA, aB, bB);
    const meanA = aA / (aA + bA);
    const meanB = aB / (aB + bB);
    expect(metrics.probBBeatsA).toBeGreaterThan(0.9);
    expect(metrics.expectedLossA - metrics.expectedLossB).toBeCloseTo(
      meanB - meanA,
      4,
    );

    // Clamps edge-case alpha=0, beta=0 gracefully without NaN
    cleanup();
    const { container } = render(
      <BetaPosteriorExplorer
        params={{
          alpha: 0,
          beta: 0,
          conversionsA: 40,
          trialsA: 400,
          conversionsB: 52,
          trialsB: 400,
          lossThresholdBps: 25,
        }}
        setParam={vi.fn()}
        resetParams={vi.fn()}
        initialParams={{ alpha: 2, beta: 18 }}
        caption="Beta posterior explorer"
      />,
    );
    expect(container.innerHTML).not.toContain("NaN");
    expect(
      screen.getByRole("img", { name: /Beta prior to posterior density curves/i }),
    ).toBeInTheDocument();
  });

  it("renders syntax-highlighted code across CalibrationPanel, RetrievalGate, and ProseBlock including nested {{scrub}} inside inline code", async () => {
    const manifest = buildTestManifest();
    manifest.calibrationQuestions = [
      {
        id: "cal-code-1",
        unlocksNodeId: "partitions-log",
        question:
          'enum Day { MONDAY, ..., FRIDAY }. Day d = Day.valueOf("FRIDAY"); which statement is true?',
        options: [
          "d == Day.FRIDAY is true",
          'valueOf("friday") also works',
        ],
        correctIndex: 0,
      },
    ];
    manifest.nodes = [
      {
        ...manifest.nodes[0]!,
        blocks: [
          {
            kind: "retrieval-gate",
            modeOrigin: "active-recall",
            timing: "pre-test",
            prompt:
              '`let mut s = String::with_capacity(16); let world = &s[6..11];` What does `world` hold?',
            options: [
              {
                id: "a",
                label: "A reference to `s` plus length 5",
                diagnosticFeedback: "Look at `s.as_ptr()` and `len`.",
              },
            ],
            correctOptionId: "a",
          },
          {
            kind: "prose",
            markdown:
              "Slice `&s[{{scrub:start}}..{{scrub:end}}]` points into `s.as_ptr()`.\n\n```rust\nlet word = first_word(&s);\n```",
            citationIds: [],
          },
          {
            kind: "interactive-widget",
            modeOrigin: "explorable",
            widgetComponent: "MockPartitionWidget",
            caption: "Slice widget",
            initialParams: { start: 6, end: 11 },
          },
        ],
      },
    ];

    setCourseRegistrySource({
      manifests: {
        "../../../../courses/kafka-internals/manifest.json": manifest,
      },
      widgets: {
        "../../../../courses/kafka-internals/widgets/MockPartitionWidget.tsx":
          async () => ({ MockPartitionWidget }),
      },
    });

    window.history.replaceState(null, "", "/course/kafka-internals");
    const { container } = render(<App />);

    // Calibration question promotes Java enum declaration to compact CodeSnippet and highlights options
    const calPanel = screen.getByTestId("calibration-panel");
    expect(calPanel.querySelector(".al-code--compact .al-tok--keyword")?.textContent).toBe(
      "enum",
    );
    expect(calPanel.querySelectorAll(".al-calibration__option code.al-inline-code").length).toBeGreaterThanOrEqual(2);

    // RetrievalGate renders without raw backticks and highlights code tokens
    const gate = screen.getByLabelText("Pre-test retrieval check");
    expect(gate.textContent).not.toContain("`");
    expect(gate.querySelector(".al-code--compact .al-tok--keyword")?.textContent).toBe("let");

    // ProseBlock resolves nested {{scrub:start}} and {{scrub:end}} inside backticked inline code
    expect(container.textContent).not.toContain("{{scrub:start}}");
    const startSpin = screen.getByRole("spinbutton", { name: "start" });
    const endSpin = screen.getByRole("spinbutton", { name: "end" });
    expect(startSpin).toHaveAttribute("aria-valuenow", "6");
    expect(endSpin).toHaveAttribute("aria-valuenow", "11");
    expect(startSpin.closest("code.al-inline-code--scrub")).not.toBeNull();

    // Fenced code block in prose renders via CodeSnippet with language badge
    expect(screen.getByText("RUST")).toBeInTheDocument();
    await screen.findByTestId("mock-widget-readout");
  });

  it("surfaces due spaced reviews on HomePage and launches inline Active Recall check via ?review=<nodeId>", async () => {
    const pastIso = new Date(Date.now() - 86_400_000 * 2).toISOString();
    window.localStorage.setItem(
      "atelier.course.runtime.v1.kafka-internals",
      JSON.stringify({
        version: 1,
        slug: "kafka-internals",
        updatedAt: pastIso,
        autoAdaptStudio: false,
        showPrunedNodes: false,
        calibration: { completed: true, skipped: false, answers: {} },
        mastery: { "partitions-log": "mastered" },
        widgetParams: {},
        retrievalGates: {},
        sandboxDrafts: {},
        teachBackDrafts: {},
        capstone: { checkedRubricIndices: [], notes: "" },
        spacedReviews: {
          "partitions-log": {
            nodeId: "partitions-log",
            stage: 0,
            intervalDays: 3,
            scheduledAt: pastIso,
            nextReviewAt: pastIso,
            lastReviewedAt: null,
            history: [],
          },
        },
      }),
    );

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ courses: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    ) as unknown as typeof fetch;

    try {
      window.history.replaceState(null, "", "/");
      render(<App />);

      const inbox = await screen.findByTestId("home-review-queue");
      expect(inbox).toHaveTextContent("1 review due today");
      expect(inbox).toHaveTextContent("Partitioned Commit Log");

      fireEvent.click(screen.getByRole("link", { name: /Review now/i }));

      const drawer = await screen.findByTestId("spaced-review-drawer");
      expect(drawer).toBeInTheDocument();
      const challenge = await screen.findByTestId("spaced-review-challenge");
      expect(challenge).toHaveTextContent(
        /When a topic has 6 partitions, how many consumers in one group can read concurrently/i,
      );

      fireEvent.click(
        within(challenge).getByRole("button", {
          name: /At most 6 active consumers/i,
        }),
      );
      expect(challenge).toHaveTextContent(/First-try recall verified/i);

      fireEvent.click(
        within(challenge).getByRole("button", { name: "Advance Schedule" }),
      );
      expect(drawer).toHaveTextContent(/7d cycle/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("renders worked-example, exercise-set, and design-drill blocks, preserves state across studio switches, hooks Tutor variation, and auto-masters", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    const manifest = buildTestManifest();
    manifest.calibrationQuestions = [];
    manifest.nodes = [
      {
        id: "phase-b-lesson",
        title: "Hybrid Retrieval & Capacity Sizing",
        dayIndex: 1,
        estimatedMinutes: 25,
        prerequisites: [],
        prunedByTimeBudget: false,
        activeModes: ["explorable", "deliberate-practice"],
        position: { x: 80, y: 120 },
        blocks: [
          {
            kind: "worked-example",
            title: "RRF Step Trace",
            language: "typescript",
            code: "const score = 1 / (k + rank);\nreturn score;",
            steps: [
              {
                title: "Init rank",
                explanation: "Begin with `rank = 1`.",
                highlightLines: [1],
                stateRows: [{ rank: "1", score: "0" }],
              },
              {
                title: "Compute score",
                explanation: "Evaluate `1 / 61`.",
                highlightLines: [2],
                stateRows: [{ rank: "1", score: "0.0164" }],
              },
            ],
          },
          {
            kind: "exercise-set",
            title: "Scoring Drills",
            exercises: [
              {
                id: "rrf-ts",
                title: "RRF Warmup",
                difficulty: "warmup",
                runtime: "typescript",
                prompt: "Export `rrf(rank)` returning `1 / (60 + rank)`.",
                starterCode: "export function rrf(rank: number) { return 0; }",
                visibleTests: [
                  {
                    id: "v1",
                    label: "rank 1",
                    kind: "ts-eval",
                    testCode: "assert(Math.abs(exports.rrf(1) - 1/61) < 1e-9);",
                  },
                ],
                hiddenTests: [
                  {
                    id: "h1",
                    label: "rank 10",
                    kind: "ts-eval",
                    testCode: "assert(Math.abs(exports.rrf(10) - 1/70) < 1e-9);",
                  },
                ],
                hintLadder: ["Return 1 / (60 + rank)."],
                referenceSolution:
                  "export function rrf(rank: number) { return 1 / (60 + rank); }",
              },
            ],
          },
          {
            kind: "design-drill",
            title: "Index RAM Drill",
            scenario: "Size an index under 64 GB.",
            estimator: {
              inputs: [
                { id: "m", label: "Chunks (M)", default: 10, min: 1, max: 50, step: 1, unit: "M" },
              ],
              formulas: [
                {
                  id: "gb",
                  label: "RAM",
                  expression: "m * 2",
                  unit: "GB",
                  minExpected: 5,
                  maxExpected: 64,
                },
              ],
            },
            decisionCards: [
              {
                id: "quant",
                prompt: "Pick vector quantization.",
                options: [
                  {
                    id: "fp16",
                    label: "FP16 HNSW",
                    tradeOffs: "Halves memory.",
                    failureModes: "Build stall.",
                    latencyImpact: "10 ms",
                    costImpact: "1 node",
                    recommended: true,
                  },
                  {
                    id: "fp32",
                    label: "FP32 Flat",
                    tradeOffs: "Exact recall.",
                    failureModes: "High latency.",
                    latencyImpact: "200 ms",
                    costImpact: "2 nodes",
                    recommended: false,
                  },
                ],
              },
            ],
          },
        ],
      },
    ];

    setCourseRegistrySource({
      manifests: {
        "../../../../courses/kafka-internals/manifest.json": manifest,
      },
      widgets: {},
    });

    window.history.replaceState(null, "", "/course/kafka-internals?studio=editorial");
    render(<App />);

    // Step worked example to Step 2 / 2
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 / 2")).toBeInTheDocument();

    // Switch to Precision Instrument and verify worked-example step persisted
    fireEvent.keyDown(window, { key: "2" });
    expect(document.documentElement.dataset.design).toBe("instrument");
    expect(screen.getByText("Step 2 / 2")).toBeInTheDocument();

    // Solve exercise-set and select design-drill decision -> node auto-masters
    const editor = screen.getByLabelText("Code editor for RRF Warmup");
    fireEvent.click(screen.getByRole("button", { name: "Run Tests" }));
    expect(await screen.findByText("Practiced")).toBeInTheDocument();
    expect(screen.queryByText(/Mentor · Try a smaller case/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run Tests" }));
    expect(await screen.findByText(/Mentor · Try a smaller case/)).toBeVisible();
    expect(screen.queryByTestId("mentor-sidebar")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mark complete" }));
    expect(screen.getByText("Completed manually")).toBeInTheDocument();
    expect(screen.getByText(/MASTERY 00\/01/)).toBeInTheDocument();
    expect(loadCourseStateSync("kafka-internals").spacedReviews).toEqual({});
    fireEvent.change(editor, {
      target: {
        value: "export function rrf(rank: number) { return 1 / (60 + rank); }",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run Tests" }));
    expect(await screen.findByText("1 / 1 SOLVED")).toBeInTheDocument();
    expect(screen.queryByText(/Mentor · Try a smaller case/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Draft a practice request" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /FP32 Flat/i }));
    expect(screen.getByText(/MASTERY 00\/01/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /FP16 HNSW/i }));
    expect(screen.getByText(/MASTERY 01\/01/)).toBeInTheDocument();
    expect(screen.getByText("Demonstrated")).toBeVisible();
    fireEvent.change(editor, { target: { value: "export function rrf() { return 0; }" } });
    expect(screen.getByText(/MASTERY 00\/01/)).toBeVisible();
    expect(screen.getByText("0 / 1 SOLVED")).toBeVisible();

    // Clicking "Generate 1 more variation" opens the Mentor sidebar in Exercise stance pre-filled
    fireEvent.click(
      screen.getByRole("button", { name: "Generate 1 more variation" }),
    );
    const tutorInput = await screen.findByLabelText("Ask the Book Mentor");
    expect((tutorInput as HTMLTextAreaElement).value).toContain("RRF Warmup");
    expect(
      within(screen.getByTestId("mentor-sidebar")).getByRole("button", {
        name: "Exercise",
      }),
    ).toHaveAttribute("data-active", "true");
  });

  it("applies schema paramSpecs to inline scrubs, filters daily sessions, runs citation-grounded Node Tutor, and grades static teach-back concepts", async () => {
    const manifest = buildTestManifest();
    const widgetBlock = manifest.nodes[0]!.blocks.find(
      (b) => b.kind === "interactive-widget",
    );
    if (widgetBlock && widgetBlock.kind === "interactive-widget") {
      widgetBlock.paramSpecs = {
        partitions: { min: 2, max: 12, step: 2, label: "Topic Partitions" },
        replicationFactor: { min: 1, max: 5, step: 1, label: "Replica Count" },
      };
    }

    setCourseRegistrySource({
      manifests: {
        "../../../../courses/kafka-internals/manifest.json": manifest,
      },
      widgets: {
        "../../../../courses/kafka-internals/widgets/PartitionRingWidget.tsx":
          async () => ({ PartitionRingWidget: MockPartitionWidget }),
      },
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ courses: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    ) as unknown as typeof fetch;

    try {
      // 1. Home "Up Next" card surfaces Day 1 session and deep-links to ?day=1&node=partitions-log
      window.history.replaceState(null, "", "/");
      render(<App />);
      const upNext = await screen.findByTestId("home-up-next");
      expect(upNext).toHaveTextContent("Partitioned Commit Log");
      fireEvent.click(
        within(upNext).getByRole("link", { name: /Start Day 1/i }),
      );

      // 2. Inline scrub uses exact paramSpecs (min=2, max=12, label="Topic Partitions")
      const partSpin = await screen.findByRole("spinbutton", {
        name: "Topic Partitions",
      });
      expect(partSpin).toHaveAttribute("aria-valuemin", "2");
      expect(partSpin).toHaveAttribute("aria-valuemax", "12");

      // 3. Daily session filter narrows visible nodes to Day 1, and timer toggles
      const dayFilter = screen.getByTestId("daily-session-filter");
      expect(
        within(dayFilter).getByRole("button", { name: "D1" }),
      ).toHaveAttribute("data-active", "true");
      expect(
        screen.queryByRole("heading", { name: "ISR Quorum & Leader Failover" }),
      ).not.toBeInTheDocument();

      // Switch to Day 2
      fireEvent.click(within(dayFilter).getByRole("button", { name: "D2" }));
      expect(
        screen.getByRole("heading", { name: "ISR Quorum & Leader Failover" }),
      ).toBeInTheDocument();

      // Switch back to All days and open Persistent AI Book Mentor sidebar
      fireEvent.click(within(dayFilter).getByRole("button", { name: "All" }));
      fireEvent.click(screen.getByTestId("mentor-toggle-btn"));
      const tutorDrawer = screen.getByTestId("mentor-sidebar");
      expect(tutorDrawer).toHaveTextContent("OVR ACTIVE");
      fireEvent.click(
        within(tutorDrawer).getByRole("button", {
          name: "Check source overrides",
        }),
      );
      await waitFor(() =>
        expect(tutorDrawer).toHaveTextContent(/min\.insync\.replicas=2/i),
      );
      expect(tutorDrawer).toHaveTextContent(/\[OVR\] SLACK/i);

      // 4. Smarter static teach-back self-check detects covered concepts & offers targeted follow-up hint
      const teachBackTextarea = screen.getByLabelText(
        "Your plain-language explanation",
      );
      fireEvent.change(teachBackTextarea, {
        target: {
          value:
            "Too many partitions inflate controller metadata and slow down leader election overhead.",
        },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Run Socratic Self-Check" }),
      );
      expect(screen.getByTestId("teach-back-selfcheck-summary")).toHaveTextContent(
        /01\/02 rubric checkpoints detected · 1 partial/i,
      );
      expect(
        screen.getByText(/Strengthen your explanation|Try addressing/i),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Check detected" }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Check detected" }));
      expect(screen.getByText(/RUBRIC 01\/02/)).toBeInTheDocument();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("audits source freshness in CourseToolbar, normalizes GitHub URLs, and round-trips progress backup JSON", async () => {
    expect(
      normalizeGitHubRepoInput("https://github.com/redis/redis/pull/42"),
    ).toBe("redis/redis");
    expect(normalizeGitHubRepoInput("acme/edge-gateway.git")).toBe(
      "acme/edge-gateway",
    );

    window.history.replaceState(null, "", "/course/kafka-internals");
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /Freshness/i }));
    const drawer = await screen.findByTestId("freshness-drawer");
    expect(drawer).toHaveTextContent(/SOURCE FRESHNESS & DRIFT DETECTION/i);
    expect(drawer).toHaveTextContent(/SUPERSEDED/);
    expect(drawer).toHaveTextContent(/OVR ACTIVE/);

    // Mark node mastered, export progress JSON, wipe storage, then restore from JSON
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(
      screen.getAllByRole("button", { name: "Mark node mastered" })[0]!,
    );
    const bundle = await buildProgressBackupBundle(["kafka-internals"]);
    expect(bundle.courses["kafka-internals"]?.mastery["partitions-log"]).toBe(
      "mastered",
    );

    window.localStorage.clear();
    const restored = await importProgressBackupJson(JSON.stringify(bundle));
    expect(restored.importedSlugs).toEqual(["kafka-internals"]);
    const roundTripped = await buildProgressBackupBundle(["kafka-internals"]);
    expect(
      roundTripped.courses["kafka-internals"]?.mastery["partitions-log"],
    ).toBe("mastered");
  });

  it("supports persistent AI Book Mentor hotkey, 4 stances, editable Mentor Memory, saved AI bonus exercises, Spaced Review, and Progress Backup round-trip", async () => {
    // 1. Schema validation rejects invalid shapes and non-interactive block kinds
    expect(
      validateBonusExerciseBlock({
        kind: "prose",
        markdown: "Plain text",
        citationIds: [],
      }).ok,
    ).toBe(false);
    expect(
      validateBonusExerciseBlock({
        kind: "exercise-set",
        title: "Missing exercises array",
      }).ok,
    ).toBe(false);

    window.history.replaceState(null, "", "/course/kafka-internals");
    render(<App />);

    // 2. Toggle Mentor sidebar with global `M` hotkey
    expect(screen.queryByTestId("mentor-sidebar")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "m" });
    let mentor = screen.getByTestId("mentor-sidebar");
    expect(mentor).toBeInTheDocument();

    // Typing `m` inside an input inside Mentor must NOT close the sidebar
    const input = within(mentor).getByLabelText("Ask the Book Mentor");
    fireEvent.keyDown(input, { key: "m" });
    expect(screen.getByTestId("mentor-sidebar")).toBeInTheDocument();

    // Esc outside the docked sidebar leaves it open; Esc inside closes it
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByTestId("mentor-sidebar")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("mentor-sidebar")).not.toBeInTheDocument();

    // On narrow screens the Mentor covers the lesson, so Esc closes it from anywhere
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    fireEvent.keyDown(window, { key: "m" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByTestId("mentor-sidebar")).not.toBeInTheDocument();
    vi.unstubAllGlobals();
    fireEvent.keyDown(window, { key: "m" });
    mentor = screen.getByTestId("mentor-sidebar");

    // 3. Edit Mentor Memory (learnerProfile: explanation depth, mastered concept, misconception)
    fireEvent.click(within(mentor).getByTestId("mentor-memory-toggle"));
    const memoryPanel = within(mentor).getByTestId("mentor-memory-panel");
    fireEvent.click(within(memoryPanel).getByRole("button", { name: "Concise" }));
    fireEvent.change(
      within(memoryPanel).getByLabelText("Add mastered concept"),
      { target: { value: "Append-only logs" } },
    );
    fireEvent.submit(
      within(memoryPanel)
        .getByLabelText("Add mastered concept")
        .closest("form")!,
    );
    fireEvent.change(
      within(memoryPanel).getByLabelText("Add recurring misconception"),
      { target: { value: "Confusing partition count with replication factor" } },
    );
    fireEvent.submit(
      within(memoryPanel)
        .getByLabelText("Add recurring misconception")
        .closest("form")!,
    );
    expect(memoryPanel).toHaveTextContent("Append-only logs");
    expect(memoryPanel).toHaveTextContent(
      "Confusing partition count with replication factor",
    );

    // 4. Test Socratic & Review stances
    fireEvent.click(within(mentor).getByRole("button", { name: "Socratic" }));
    fireEvent.click(
      within(mentor).getByRole("button", { name: "Socratic check" }),
    );
    await waitFor(() =>
      expect(mentor).toHaveTextContent(/Grounded Book Mentor · Socratic Mode/i),
    );

    // Run broken sandbox assertions first so Review stance sees failing assertions
    const runButtons = screen.getAllByRole("button", { name: /Run Assertions/i });
    fireEvent.click(runButtons[0]!);
    await waitFor(() =>
      expect(within(mentor).getByTestId("mentor-context-strip")).toHaveTextContent(
        /CODE \d+ · \d+ FAIL/,
      ),
    );

    fireEvent.click(within(mentor).getByRole("button", { name: "Review" }));
    fireEvent.click(
      within(mentor).getByRole("button", { name: "Review my code buffer" }),
    );
    await waitFor(() =>
      expect(mentor).toHaveTextContent(/Grounded Book Mentor · Review Mode/i),
    );
    expect(mentor).toHaveTextContent(/Confusing partition count/i);

    // 5. Generate Bonus Exercise, preview interactively, and Save to Lesson
    fireEvent.click(within(mentor).getByRole("button", { name: "Exercise" }));
    fireEvent.click(
      within(mentor).getByRole("button", { name: "Edge-case check" }),
    );
    const preview = await within(mentor).findByTestId("mentor-bonus-preview");
    expect(preview).toHaveTextContent(/PREVIEW · Retrieval Check/i);

    const saveBtn = within(preview).getByTestId("mentor-save-bonus-btn");
    fireEvent.click(saveBtn);
    expect(saveBtn).toHaveTextContent("Saved to Lesson ✓");

    // Inline AI PRACTICE block renders inside the lesson
    const savedBlocks = await screen.findAllByTestId("saved-bonus-block");
    expect(savedBlocks.length).toBe(1);
    expect(savedBlocks[0]!).toHaveTextContent("AI PRACTICE");

    // 6. Spaced Review includes the saved AI Practice bonus block
    const bundle = await buildProgressBackupBundle(["kafka-internals"]);
    const savedForNode =
      bundle.courses["kafka-internals"]?.savedBonusBlocks["partitions-log"] ?? [];
    expect(savedForNode).toHaveLength(1);
    expect(
      bundle.courses["kafka-internals"]?.learnerProfile.explanationDepth,
    ).toBe("concise");
    expect(
      bundle.courses["kafka-internals"]?.learnerProfile.masteredConcepts,
    ).toContain("Append-only logs");
    expect(
      bundle.courses["kafka-internals"]?.spacedReviews["partitions-log"],
    ).toBeDefined();

    const recallChallenge = extractRecallChallenge(
      buildTestManifest(),
      "partitions-log",
      savedForNode,
    );
    expect(recallChallenge?.sourceLabel).toContain("AI Practice");

    // 7. Progress Backup JSON round-trip preserves savedBonusBlocks & learnerProfile
    window.localStorage.clear();
    await importProgressBackupJson(JSON.stringify(bundle));
    const restored = await buildProgressBackupBundle(["kafka-internals"]);
    expect(
      restored.courses["kafka-internals"]?.savedBonusBlocks["partitions-log"],
    ).toHaveLength(1);
    expect(
      restored.courses["kafka-internals"]?.learnerProfile.misconceptions,
    ).toContain("Confusing partition count with replication factor");

    // 8. Removing the saved AI Practice block cleans it up from the lesson
    fireEvent.click(
      within(savedBlocks[0]!).getByRole("button", { name: /Remove saved AI practice/i }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("saved-bonus-block")).not.toBeInTheDocument(),
    );
  });
});
