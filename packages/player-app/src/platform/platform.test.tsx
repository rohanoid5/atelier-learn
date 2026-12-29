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
import type { CourseManifest, CourseRequest } from "@atelier/schema";
import * as UiPrimitives from "@atelier/ui-primitives";
import { App } from "../App";
import {
  loadCourseWidget,
  resolveWidgetModuleUrl,
  setCourseRegistrySource,
  setDynamicWidgetImporterForTest,
  type CourseWidgetProps,
} from "../runtime/courseRegistry";
import {
  setStaticCatalogLoaderForTest,
  type StaticCatalog,
} from "../runtime/staticCatalog";
import { resetCompileManagerForTest } from "../runtime/compileManager";
import { buildSharedImportMap } from "../runtime/shared/importMap";
import SharedReact, { useState as sharedUseState } from "../runtime/shared/vendor-react";
import * as SharedJsxRuntime from "../runtime/shared/vendor-react-jsx-runtime";
import * as SharedUiPrimitives from "../runtime/shared/ui-primitives";
import { createEmptyCourseState } from "../runtime/persistence";
import { scheduleNodeReview } from "../runtime/spacedReview";
import {
  DisabledCompilerAdapter,
  TauriAiProviderAdapter,
  TauriCompilerAdapter,
  TauriDesktopExporterAdapter,
  TauriSqliteStorageAdapter,
  ViteDevCompilerAdapter,
  formatRouteHref,
  getCompilerAdapter,
  getStorageAdapter,
  parseHashLocation,
  setAiProviderAdapterForTest,
  setCompilerAdapterForTest,
  setDesktopCoursesAdapterForTest,
  setDesktopExporterAdapterForTest,
  setMcpConfigAdapterForTest,
  setPlatformOverridesForTest,
  setStorageAdapterForTest,
  type AiProviderAdapter,
  type CompileEvent,
  type DesktopCoursesAdapter,
  type DesktopExporterAdapter,
  type ProviderStatusResponse,
  type SqlDatabaseLike,
} from "./index";

const SAMPLE_REQUEST: CourseRequest = {
  slug: "raft-safety",
  format: "sprint",
  topic: "Raft Safety & Log Matching",
  goal: "on-call-readiness",
  timeBudget: { days: 2, minutesPerDay: 45 },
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
};

function buildSampleManifest(): CourseManifest {
  return {
    version: "1.0",
    compiledAt: "2026-12-17T10:00:00Z",
    request: SAMPLE_REQUEST,
    citations: [],
    calibrationQuestions: [],
    nodes: [
      {
        id: "election-safety",
        title: "Leader Election Safety",
        dayIndex: 1,
        estimatedMinutes: 25,
        prerequisites: [],
        prunedByTimeBudget: false,
        activeModes: ["teach-back"],
        position: { x: 40, y: 80 },
        blocks: [
          {
            kind: "teach-back-challenge",
            modeOrigin: "teach-back",
            persona: "Skeptical Distributed Systems Engineer",
            openingChallenge: "Why can't two leaders win in the same term?",
            edgeCaseProbes: [
              "What if a network partition splits 5 nodes into 2 and 3?",
              "What if a stale leader reconnects after missing two terms?",
            ],
            rubricKeyPoints: [
              "Quorum intersection guarantees any two majorities share a voter",
              "Each server votes at most once per term",
            ],
          },
        ],
      },
    ],
    capstone: {
      title: "Partition Healing Drill",
      brief: "Heal a split cluster without committed log divergence.",
      estimatedMinutes: 20,
      evaluationRubric: ["Zero committed entry rollbacks"],
    },
  };
}

describe("Phase 6 Platform Abstraction & Dual-Mode Player", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    document.documentElement.dataset.design = "editorial";
    document.documentElement.dataset.mode = "light";
    setPlatformOverridesForTest(null);
    setStorageAdapterForTest(null);
    setCompilerAdapterForTest(null);
    setAiProviderAdapterForTest(null);
    setDesktopCoursesAdapterForTest(null);
    setDesktopExporterAdapterForTest(null);
    setStaticCatalogLoaderForTest(null);
    setDynamicWidgetImporterForTest(null);
    resetCompileManagerForTest();
    setCourseRegistrySource({
      manifests: {
        "../../../../courses/raft-safety/manifest.json": buildSampleManifest(),
      },
      widgets: {},
    });
  });

  afterEach(() => {
    cleanup();
    setPlatformOverridesForTest(null);
    setStorageAdapterForTest(null);
    setCompilerAdapterForTest(null);
    setAiProviderAdapterForTest(null);
    setDesktopCoursesAdapterForTest(null);
    setDesktopExporterAdapterForTest(null);
    setStaticCatalogLoaderForTest(null);
    setDynamicWidgetImporterForTest(null);
    resetCompileManagerForTest();
    setCourseRegistrySource(null);
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  });

  it("parses hash locations and routes /#/course/<slug> in static-site mode", async () => {
    expect(
      parseHashLocation("#/course/raft-safety?studio=instrument&mode=dark"),
    ).toEqual({
      pathname: "/course/raft-safety",
      search: "?studio=instrument&mode=dark",
    });

    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });
    expect(formatRouteHref("/course/raft-safety")).toBe("#/course/raft-safety");

    window.history.replaceState(
      null,
      "",
      "/subpath/#/course/raft-safety?studio=instrument&mode=dark",
    );
    render(<App />);

    expect(document.documentElement.dataset.design).toBe("instrument");
    expect(document.documentElement.dataset.mode).toBe("dark");
    expect(
      screen.getByRole("heading", { name: "Leader Election Safety" }),
    ).toBeInTheDocument();

    // Switching studio updates the hash query without losing the hash route
    fireEvent.keyDown(window, { key: "3" });
    await waitFor(() =>
      expect(document.documentElement.dataset.design).toBe("spatial"),
    );
    expect(window.location.hash).toContain("#/course/raft-safety?");
    expect(window.location.hash).toContain("studio=spatial");
  });

  it("hides /new intake and /settings MCP routes in static-site mode without calling /api/courses", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    setStaticCatalogLoaderForTest(async () => null);
    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });

    window.history.replaceState(null, "", "/#/");
    render(<App />);

    expect(screen.getByText("Atelier Learn · Static Player")).toBeInTheDocument();
    expect(screen.getByText("raft-safety")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Create new course/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /^Settings$/i }),
    ).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/courses");

    cleanup();
    window.history.replaceState(null, "", "/#/new");
    render(<App />);
    expect(
      screen.getByRole("heading", {
        name: /Authoring & Settings are disabled in Static Player mode/i,
      }),
    ).toBeInTheDocument();

    cleanup();
    window.history.replaceState(null, "", "/#/settings/mcp");
    render(<App />);
    expect(
      screen.getByRole("heading", {
        name: /Authoring & Settings are disabled in Static Player mode/i,
      }),
    ).toBeInTheDocument();
  });

  it("renders Static Socratic Self-Check fallback on teach-back-challenge when no desktop runtime is present", () => {
    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });
    window.history.replaceState(null, "", "/#/course/raft-safety");
    render(<App />);

    expect(screen.getByTestId("teach-back-static-fallback")).toBeInTheDocument();
    expect(
      screen.getByText(/TEACH-BACK · STATIC SOCRATIC SELF-CHECK/i),
    ).toBeInTheDocument();

    const textarea = screen.getByLabelText("Your plain-language explanation");
    fireEvent.change(textarea, {
      target: {
        value:
          "Quorum intersection guarantees any two majorities share a voter, and each server votes once per term.",
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Run Socratic Self-Check" }),
    );
    expect(screen.getByTestId("teach-back-selfcheck-summary")).toHaveTextContent(
      "02/02 rubric checkpoints detected",
    );

    // Desktop runtime hides the static fallback banner
    cleanup();
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    window.history.replaceState(null, "", "/course/raft-safety");
    render(<App />);
    expect(
      screen.queryByTestId("teach-back-static-fallback"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/TEACH-BACK CHALLENGE · DESKTOP STUDIO/i),
    ).toBeInTheDocument();
  });

  it("labels a local Mentor fallback and retries the desktop provider on the next request", async () => {
    const provider = new TauriAiProviderAdapter();
    vi.spyOn(provider, "getStatus").mockRejectedValue(new Error("Unavailable"));
    vi.spyOn(provider, "askNodeTutor")
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockResolvedValueOnce({ reply: "Compare the two quorums.", providerLabel: "Test provider", citedIds: [] });
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    setAiProviderAdapterForTest(provider);
    window.history.replaceState(null, "", "/course/raft-safety");
    render(<App />);
    fireEvent.click(await screen.findByTestId("mentor-toggle-btn"));
    expect(await screen.findByText(/Provider status unavailable/)).toBeVisible();
    const ask = () => {
      fireEvent.change(screen.getByLabelText("Ask the Book Mentor"), { target: { value: "Explain quorum" } });
      fireEvent.click(screen.getByRole("button", { name: "Ask Mentor" }));
    };
    ask();
    expect(await screen.findByText(/Local fallback ·/)).toBeVisible();
    ask();
    expect(await screen.findByText("Live AI · Test provider")).toBeVisible();
    expect(screen.getByText("Compare the two quorums.")).toBeVisible();
  });

  it("selects SQLite StorageAdapter on Tauri Desktop and persists across all 4 normalized tables", async () => {
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    expect(getStorageAdapter().backend).toBe("sqlite");

    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });
    expect(getStorageAdapter().backend).toBe("web");

    const executed: Array<{ query: string; binds?: unknown[] }> = [];
    const mockDb: SqlDatabaseLike = {
      execute: vi.fn(async (query: string, bindValues?: unknown[]) => {
        executed.push({ query, binds: bindValues });
        return { rowsAffected: 1 };
      }),
      select: async <T,>(query: string): Promise<T> => {
        if (query.includes("FROM courses")) {
          return [
            {
              slug: "raft-safety",
              topic: "Raft Safety",
              preferred_studio: "instrument",
              compiled_at: "2026-12-17T10:00:00Z",
              has_manifest: 1,
              has_request: 1,
              studio_override: "instrument",
              auto_adapt_studio: 1,
              show_pruned_nodes: 0,
              active_node_id: "election-safety",
              calibration_json: JSON.stringify({
                completed: true,
                skipped: false,
                answers: { "cal-1": 1 },
              }),
              capstone_json: JSON.stringify({
                checkedRubricIndices: [0],
                notes: "Verified split-brain recovery.",
              }),
              widget_params_json: JSON.stringify({
                "election-safety": { voters: 5 },
              }),
              retrieval_gates_json: JSON.stringify({}),
              feynman_drafts_json: JSON.stringify({}),
              lesson_evidence_json: executed.find((q) => q.query.includes("INTO courses"))?.binds?.[16],
              updated_at: "2026-12-17T12:00:00Z",
            },
          ] as unknown as T;
        }
        if (query.includes("FROM mastery_progress")) {
          return [
            { node_id: "election-safety", status: "pre-mastered" },
            { node_id: "manual", status: "completed" },
          ] as unknown as T;
        }
        if (query.includes("FROM sandbox_drafts")) {
          return [
            {
              block_key: "election-safety::0",
              code: '{"quorum": 3}',
              revealed_hints: 1,
              results_json: JSON.stringify([
                { id: "q-1", label: "Quorum check", passed: true, message: "OK" },
              ]),
              run_count: 2,
            },
          ] as unknown as T;
        }
        if (query.includes("FROM book_progress")) {
          return [
            {
              active_chapter_id: "ch-02",
              chapter_calibration_json: JSON.stringify({
                "ch-01": { completed: true, skipped: false, answers: {} },
              }),
              learner_profile_json: JSON.stringify({ misconceptions: ["Quorum is N"] }),
              saved_bonus_blocks_json: null,
            },
          ] as unknown as T;
        }
        if (query.includes("FROM spaced_reviews")) {
          return [
            {
              node_id: "election-safety",
              stage: 1,
              interval_days: 7,
              scheduled_at: "2026-12-17T10:00:00Z",
              next_review_at: "2026-12-24T10:00:00Z",
              last_reviewed_at: "2026-12-20T10:00:00Z",
              history_json: JSON.stringify([
                {
                  at: "2026-12-20T10:00:00Z",
                  outcome: "pass",
                  intervalDays: 3,
                },
              ]),
            },
          ] as unknown as T;
        }
        return [] as unknown as T;
      },
    };

    const adapter = new TauriSqliteStorageAdapter(async () => mockDb);
    const state = createEmptyCourseState("raft-safety");
    state.lessonNotes["ch-02::quorum"] = {
      step: "ch-02::quorum::reflect", reflection: "Two majorities must intersect.", comparisons: [],
    };
    state.exerciseSets["ch-02::quorum::1"] = {
      activeExerciseId: "second",
      items: { second: UiPrimitives.createDefaultExerciseItemState("return 2;") },
    };
    state.designDrills["ch-02::quorum::2"] = {
      inputValues: {}, selectedOptions: { quorum: "majority" }, comparedCards: {},
    };
    state.mastery["election-safety"] = "mastered";
    state.sandboxDrafts["election-safety::0"] = {
      code: '{"quorum": 3}',
      revealedHints: 1,
      results: [{ id: "q-1", label: "Quorum check", passed: true, message: "OK" }],
      runCount: 2,
    };
    state.spacedReviews["election-safety"] = scheduleNodeReview(
      "election-safety",
      "2026-12-17T10:00:00Z",
    );

    await adapter.saveCourseState(state);
    expect(executed.some((q) => q.query.includes("INTO book_progress"))).toBe(false);
    await adapter.saveCourseState({
      ...state,
      activeChapterId: "ch-02",
      sandboxDrafts: { "ch-02::quorum::3": state.sandboxDrafts["election-safety::0"]! },
    });
    expect(
      executed.find((q) => q.query.includes("INTO book_progress"))?.binds?.[1],
    ).toBe("ch-02");
    expect(executed.at(-2)?.binds?.slice(1, 3)).toEqual(["ch-02::quorum::3", "ch-02::quorum"]);

    expect(executed.some((q) => q.query.includes("INTO courses"))).toBe(true);
    expect(
      executed.some((q) => q.query.includes("INTO mastery_progress")),
    ).toBe(true);
    expect(executed.some((q) => q.query.includes("INTO sandbox_drafts"))).toBe(
      true,
    );
    expect(executed.some((q) => q.query.includes("INTO spaced_reviews"))).toBe(
      true,
    );

    const hydrated = await adapter.loadCourseState("raft-safety");
    expect(hydrated?.studioOverride).toBe("instrument");
    expect(hydrated?.activeChapterId).toBe("ch-02");
    expect(hydrated?.chapterCalibration["ch-01"]?.completed).toBe(true);
    expect(hydrated?.learnerProfile.misconceptions).toEqual(["Quorum is N"]);
    expect(hydrated?.mastery["election-safety"]).toBe("pre-mastered");
    expect(hydrated?.mastery.manual).toBe("completed");
    expect(hydrated?.exerciseSets).toEqual(state.exerciseSets);
    expect(hydrated?.lessonNotes).toEqual(state.lessonNotes);
    expect(hydrated?.designDrills).toEqual(state.designDrills);
    expect(hydrated?.sandboxDrafts["election-safety::0"]?.code).toBe(
      '{"quorum": 3}',
    );
    expect(hydrated?.spacedReviews["election-safety"]?.intervalDays).toBe(7);
  });

  it("dispatches CompilerAdapter across Tauri Channel IPC, Vite dev SSE, and disabled static-site mode", async () => {
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    expect(getCompilerAdapter().mode).toBe("tauri");

    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: false });
    expect(getCompilerAdapter().mode).toBe("vite-dev-sse");

    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });
    expect(getCompilerAdapter().mode).toBe("disabled");

    // 1. Tauri IPC Channel streaming
    let capturedHandler: ((ev: CompileEvent) => void) | undefined;
    const fakeChannelFactory = <T,>() => {
      const ch = {
        id: 1,
        set onmessage(fn: (ev: T) => void) {
          capturedHandler = fn as unknown as (ev: CompileEvent) => void;
        },
        get onmessage() {
          return (capturedHandler ?? (() => undefined)) as unknown as (
            ev: T,
          ) => void;
        },
      };
      return ch as unknown as import("@tauri-apps/api/core").Channel<T>;
    };
    const invokeMock = vi.fn(async (cmd: string) => {
      if (cmd === "start_course_compile") {
        capturedHandler?.({
          kind: "started",
          slug: SAMPLE_REQUEST.slug,
          message: "Desktop compile started",
          timestamp: "1",
        });
        capturedHandler?.({
          kind: "completed",
          slug: SAMPLE_REQUEST.slug,
          manifestPath: "courses/raft-safety/manifest.json",
          message: "Done",
          timestamp: "2",
        });
      }
      return undefined as never;
    });

    const tauriCompiler = new TauriCompilerAdapter(
      invokeMock,
      fakeChannelFactory,
    );
    const tauriEvents: CompileEvent[] = [];
    const tauriHandle = tauriCompiler.startCourseCompile(SAMPLE_REQUEST, (ev) =>
      tauriEvents.push(ev),
    );
    await tauriHandle.done;
    expect(invokeMock).toHaveBeenCalledWith(
      "start_course_compile",
      expect.objectContaining({ request: SAMPLE_REQUEST }),
    );
    expect(tauriEvents.map((e) => e.kind)).toEqual(["started", "completed"]);

    // 2. Vite dev SSE fallback
    const ssePayload = [
      `data: ${JSON.stringify({ kind: "started", slug: "raft-safety", message: "SSE start", timestamp: "1" })}\n\n`,
      `data: ${JSON.stringify({ kind: "completed", slug: "raft-safety", manifestPath: "courses/raft-safety/manifest.json", message: "SSE done", timestamp: "2" })}\n\n`,
    ].join("");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(ssePayload, {
            status: 200,
            headers: { "Content-Type": "text/event-stream" },
          }),
      ),
    );
    const viteCompiler = new ViteDevCompilerAdapter();
    const sseEvents: CompileEvent[] = [];
    await viteCompiler.startCourseCompile(SAMPLE_REQUEST, (ev) =>
      sseEvents.push(ev),
    ).done;
    expect(sseEvents.map((e) => e.kind)).toEqual(["started", "completed"]);

    // 3. Disabled static-site compiler
    const disabledCompiler = new DisabledCompilerAdapter();
    const disabledEvents: CompileEvent[] = [];
    await disabledCompiler.startCourseCompile(SAMPLE_REQUEST, (ev) =>
      disabledEvents.push(ev),
    ).done;
    expect(disabledEvents[0]?.kind).toBe("failed");
    const saveRes = await disabledCompiler.saveCourseRequest(SAMPLE_REQUEST);
    expect(saveRes.status).toBe("error");
  });

  it("renders Settings route in desktop mode with CLI agent status", async () => {
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    window.history.replaceState(null, "", "/settings");
    render(<App />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          name: /^Settings$/i,
        }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("SQLite (sqlite:atelier.db)")).toBeInTheDocument();
    expect(screen.getByText("Claude Code")).toBeInTheDocument();
    expect(screen.getByText("OpenCode")).toBeInTheDocument();
    expect(screen.getByText("Codex")).toBeInTheDocument();
  });

  it("exposes live React 19 singleton and @atelier/ui-primitives via the shared ImportMap bridge", () => {
    expect(SharedReact).toBe(React);
    expect(sharedUseState).toBe(React.useState);
    expect(typeof SharedJsxRuntime.jsx).toBe("function");
    expect(typeof SharedJsxRuntime.jsxs).toBe("function");
    expect(SharedJsxRuntime.Fragment).toBe(React.Fragment);

    expect(SharedUiPrimitives.ScrubbableNumber).toBe(
      UiPrimitives.ScrubbableNumber,
    );
    expect(SharedUiPrimitives.SimulationFrame).toBe(
      UiPrimitives.SimulationFrame,
    );
    expect(SharedUiPrimitives.ParameterBar).toBe(UiPrimitives.ParameterBar);
    expect(SharedUiPrimitives.ProvenancePopover).toBe(
      UiPrimitives.ProvenancePopover,
    );
    expect(SharedUiPrimitives.RetrievalGate).toBe(UiPrimitives.RetrievalGate);
    expect(SharedUiPrimitives.FaultSandbox).toBe(UiPrimitives.FaultSandbox);
    expect(SharedUiPrimitives.CodeSnippet).toBe(UiPrimitives.CodeSnippet);
    expect(SharedUiPrimitives.InlineCode).toBe(UiPrimitives.InlineCode);
    expect(SharedUiPrimitives.InlineFormattedText).toBe(
      UiPrimitives.InlineFormattedText,
    );
    expect(SharedUiPrimitives.tokenizeCode).toBe(UiPrimitives.tokenizeCode);

    expect(buildSharedImportMap({ mode: "build", base: "./" })).toEqual({
      imports: {
        react: "./assets/vendor-react.esm.js",
        "react/jsx-runtime": "./assets/vendor-react-jsx-runtime.esm.js",
        "@atelier/ui-primitives": "./assets/ui-primitives.esm.js",
      },
    });
    expect(buildSharedImportMap({ mode: "serve" }).imports.react).toBe(
      "/src/runtime/shared/vendor-react.ts",
    );
  });

  it("dispatches widget imports across atelier:// desktop, relative static-site, and Vite dev glob", async () => {
    const DummyWidget = ({ caption }: CourseWidgetProps) => (
      <div>{caption}</div>
    );
    const importerMock = vi.fn(async () => ({ DemoSim: DummyWidget }));
    setDynamicWidgetImporterForTest(importerMock);

    // 1. Tauri Desktop runtime -> atelier://localhost/courses/<slug>/widgets/<Name>.js
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    expect(resolveWidgetModuleUrl("raft-safety", "DemoSim")).toBe(
      "atelier://localhost/courses/raft-safety/widgets/DemoSim.js",
    );
    const desktopWidget = await loadCourseWidget("raft-safety", "DemoSim");
    expect(desktopWidget).toBe(DummyWidget);
    expect(importerMock).toHaveBeenCalledWith(
      "atelier://localhost/courses/raft-safety/widgets/DemoSim.js",
    );

    // 2. Exported Static Website -> ./courses/<slug>/widgets/<Name>.js
    importerMock.mockClear();
    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });
    expect(resolveWidgetModuleUrl("raft-safety", "DemoSim")).toBe(
      "./courses/raft-safety/widgets/DemoSim.js",
    );
    const staticWidget = await loadCourseWidget("raft-safety", "DemoSim");
    expect(staticWidget).toBe(DummyWidget);
    expect(importerMock).toHaveBeenCalledWith(
      "./courses/raft-safety/widgets/DemoSim.js",
    );

    // 3. Vite local web dev -> import.meta.glob source
    importerMock.mockClear();
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: false });
    expect(resolveWidgetModuleUrl("raft-safety", "DemoSim")).toBeNull();
    setCourseRegistrySource({
      manifests: {
        "../../../../courses/raft-safety/manifest.json": buildSampleManifest(),
      },
      widgets: {
        "../../../../courses/raft-safety/widgets/DemoSim.tsx": async () => ({
          DemoSim: DummyWidget,
        }),
      },
    });
    const devWidget = await loadCourseWidget("raft-safety", "DemoSim");
    expect(devWidget).toBe(DummyWidget);
    expect(importerMock).not.toHaveBeenCalled();

    // 4. Rejects unsafe traversal identifiers
    expect(() => resolveWidgetModuleUrl("../escape", "DemoSim")).toThrow(
      /Unsafe course slug/,
    );
    expect(() => resolveWidgetModuleUrl("raft-safety", "../Evil")).toThrow(
      /Unsafe widget component name/,
    );
  });

  it("manages GitHub Copilot OAuth and BYOK OS Keychain credentials in Settings -> AI Provider drawer", async () => {
    let currentStatus: ProviderStatusResponse = {
      settings: {
        authMode: "github-copilot",
        byokProvider: "anthropic",
        model: "gpt-5",
      },
      hasStoredSecret: false,
      storedSecretAccount: "github-copilot:oauth",
      copilot: {
        cliFound: true,
        cliPath: "/usr/local/bin/copilot",
        authenticated: false,
        login: null,
        statusMessage: "Copilot CLI detected; sign in via OAuth.",
      },
    };

    const invokeMock = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "get_ai_provider_status") {
        return currentStatus;
      }
      if (cmd === "trigger_copilot_oauth_signin") {
        return {
          started: true,
          authenticated: false,
          login: null,
          message: "Launched `copilot login --web-flow` OAuth flow.",
          commandHint: "copilot login --web-flow",
        };
      }
      if (cmd === "save_ai_provider_config") {
        const input = (
          args as {
            input: {
              authMode: "github-copilot" | "claude" | "opencode" | "codex" | "byok";
              byokProvider: "anthropic" | "openai" | "gemini" | "ollama";
              model: string;
              endpointUrl?: string;
              apiKey?: string;
            };
          }
        ).input;
        currentStatus = {
          ...currentStatus,
          settings: {
            authMode: input.authMode,
            byokProvider: input.byokProvider,
            model: input.model,
            endpointUrl: input.endpointUrl,
          },
          hasStoredSecret: Boolean(input.apiKey) || currentStatus.hasStoredSecret,
          storedSecretAccount:
            input.authMode === "byok"
              ? `byok:${input.byokProvider}`
              : input.authMode === "github-copilot"
                ? "github-copilot:oauth"
                : `cli:${input.authMode}`,
        };
        return currentStatus;
      }
      if (cmd === "delete_ai_provider_secret") {
        currentStatus = {
          ...currentStatus,
          hasStoredSecret: false,
        };
        return currentStatus;
      }
      if (cmd === "list_ai_provider_models") {
        return [
          { id: "claude-sonnet-4.5", name: "Claude Sonnet 4.5" },
          { id: "gpt-5.4", name: "GPT-5.4" },
        ];
      }
      return undefined as never;
    });

    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    setAiProviderAdapterForTest(new TauriAiProviderAdapter(invokeMock as never));
    window.history.replaceState(null, "", "/settings");
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Configure AI Provider" }));
    await waitFor(() =>
      expect(screen.getByTestId("ai-provider-drawer")).toBeInTheDocument(),
    );

    // 1. GitHub Copilot OAuth trigger + Fetch models dropdown
    fireEvent.click(
      screen.getByRole("button", { name: "Sign in with GitHub OAuth" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText(/Launched `copilot login --web-flow` OAuth flow/i),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Fetch models" }));
    await waitFor(() =>
      expect(screen.getByText("02 available")).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Copilot model"), {
      target: { value: "gpt-5.4" },
    });
    expect((screen.getByLabelText("Copilot model") as HTMLSelectElement).value).toBe(
      "gpt-5.4",
    );

    // 2. Switch to BYOK -> Anthropic -> save secret to OS Keychain
    fireEvent.click(screen.getByRole("radio", { name: /Bring Your Own Key/i }));
    fireEvent.change(screen.getByLabelText(/API key/i), {
      target: { value: "sk-ant-test-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save AI Provider" }));

    await waitFor(() =>
      expect(screen.getByText("Stored in OS Keychain")).toBeInTheDocument(),
    );
    expect(invokeMock).toHaveBeenCalledWith(
      "save_ai_provider_config",
      expect.objectContaining({
        input: expect.objectContaining({
          authMode: "byok",
          byokProvider: "anthropic",
          apiKey: "sk-ant-test-key",
        }),
      }),
    );

    // 3. Delete stored credential from OS Keychain
    fireEvent.click(
      screen.getByRole("button", { name: "Remove stored key from Keychain" }),
    );
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("delete_ai_provider_secret", {
        account: "byok:anthropic",
      }),
    );

    // 4. Switch between Claude Code, OpenCode, and Codex CLI integrations
    fireEvent.click(screen.getByRole("radio", { name: /Claude Code/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save AI Provider" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "save_ai_provider_config",
        expect.objectContaining({
          input: expect.objectContaining({ authMode: "claude" }),
        }),
      ),
    );

    fireEvent.click(screen.getByRole("radio", { name: /OpenCode/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save AI Provider" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "save_ai_provider_config",
        expect.objectContaining({
          input: expect.objectContaining({ authMode: "opencode" }),
        }),
      ),
    );

    fireEvent.click(screen.getByRole("radio", { name: /Codex/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save AI Provider" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "save_ai_provider_config",
        expect.objectContaining({
          input: expect.objectContaining({ authMode: "codex" }),
        }),
      ),
    );
  });

  it("conducts live multi-turn Socratic teach-back questioning in Desktop Studio and invokes cancel_course_compile", async () => {
    const sendTurnMock = vi.fn(async () => ({
      reply: "What if a stale leader wakes up from a GC pause after two terms?",
      coveredRubricIndices: [0],
      providerLabel: "Anthropic · claude-sonnet-4-5",
      masteryReady: false,
    }));

    const providerStub: AiProviderAdapter = {
      mode: "tauri",
      getStatus: vi.fn(),
      saveConfig: vi.fn(),
      deleteSecret: vi.fn(),
      testConnection: vi.fn(),
      triggerCopilotOAuth: vi.fn(),
      listModels: vi.fn(async () => []),
      sendTeachBackTurn: sendTurnMock,
      askNodeTutor: vi.fn(),
    };

    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    setAiProviderAdapterForTest(providerStub);
    window.history.replaceState(null, "", "/course/raft-safety");
    render(<App />);

    expect(screen.getByTestId("teach-back-live-thread")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Live Socratic reply"), {
      target: {
        value: "Any two majorities must share at least one overlapping voter.",
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Send Socratic Reply" }),
    );

    await waitFor(() =>
      expect(
        screen.getByText(/stale leader wakes up from a GC pause/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("Anthropic · claude-sonnet-4-5")).toBeInTheDocument();
    expect(screen.getByText(/RUBRIC 01\/02/)).toBeInTheDocument();
    expect(sendTurnMock).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: "raft-safety",
        nodeId: "election-safety",
        persona: "Skeptical Distributed Systems Engineer",
      }),
    );

    // Also verify TauriCompilerAdapter.cancel() invokes cancel_course_compile
    const invokeCancel = vi.fn(async () => true as never);
    const fakeChannelFactory = <T,>() =>
      ({ id: 1, onmessage: () => undefined }) as unknown as import("@tauri-apps/api/core").Channel<T>;
    const compiler = new TauriCompilerAdapter(invokeCancel, fakeChannelFactory);
    const handle = compiler.startCourseCompile(SAMPLE_REQUEST, () => undefined);
    handle.cancel();
    expect(invokeCancel).toHaveBeenCalledWith("cancel_course_compile", {
      slug: SAMPLE_REQUEST.slug,
    });
    await handle.done;
  });

  it("discovers $APPDATA in-progress drafts with Resume compile and opens runtime-compiled Desktop manifests", async () => {
    const appdataRequest: CourseRequest = {
      ...SAMPLE_REQUEST,
      slug: "consistent-hashing-vnodes",
      topic: "Consistent Hashing & Virtual Nodes",
      preferredStudio: "spatial",
    };
    const appdataManifest: CourseManifest = {
      ...buildSampleManifest(),
      request: appdataRequest,
    };

    const desktopCoursesStub: DesktopCoursesAdapter = {
      listCourses: vi.fn(async () => [
        {
          slug: appdataRequest.slug,
          hasRequest: true,
          hasManifest: false,
          widgetCount: 3,
          topic: appdataRequest.topic,
          preferredStudio: "spatial",
          updatedAt: "2026-12-18T12:52:00Z",
          request: appdataRequest,
        },
      ]),
      readBook: vi.fn(async () => null),
      readChapter: vi.fn(async () => null),
      readManifest: vi.fn(async (slug: string) =>
        slug === appdataRequest.slug ? appdataManifest : null,
      ),
    };

    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    setDesktopCoursesAdapterForTest(desktopCoursesStub);
    setCourseRegistrySource({ manifests: {}, widgets: {} });

    window.history.replaceState(null, "", "/");
    render(<App />);

    // 1. In-progress $APPDATA course appears on Studio Home without raw slug column
    const resumeBtn = await screen.findByRole("button", {
      name: /3 widgets · Resume compile →/i,
    });
    expect(
      screen.getByText("Consistent Hashing & Virtual Nodes"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("consistent-hashing-vnodes"),
    ).not.toBeInTheDocument();

    fireEvent.click(resumeBtn);
    await waitFor(() =>
      expect(window.location.pathname).toBe("/new"),
    );
    expect(
      screen.getByDisplayValue("Consistent Hashing & Virtual Nodes"),
    ).toBeInTheDocument();

    // 2. Starting a brand-new course from Home resets any previous intake draft
    cleanup();
    window.history.replaceState(null, "", "/");
    render(<App />);
    const customBtn = await screen.findByRole("button", {
      name: "Create new course",
    });
    fireEvent.click(customBtn);
    await waitFor(() => expect(window.location.pathname).toBe("/new"));
    expect(
      screen.queryByDisplayValue("Consistent Hashing & Virtual Nodes"),
    ).not.toBeInTheDocument();

    // 3. Opening a newly compiled $APPDATA course loads its manifest dynamically in CoursePlayerPage
    cleanup();
    window.history.replaceState(
      null,
      "",
      `/course/${appdataRequest.slug}`,
    );
    render(<App />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Leader Election Safety" }),
      ).toBeInTheDocument(),
    );
    expect(desktopCoursesStub.readManifest).toHaveBeenCalledWith(
      appdataRequest.slug,
    );
  });

  it("boots directly into /#/course/<slug> for 1-course static catalog.json and renders searchable Academy Catalog with progress badges for 2+ courses", async () => {
    const singleCatalog: StaticCatalog = {
      version: "1.0",
      generatedAt: "2026-12-21T08:00:00Z",
      siteTitle: "Raft Safety Tutorial",
      defaultStudio: "instrument",
      courses: [
        {
          slug: "raft-safety",
          title: "Raft Safety & Log Matching",
          goal: "on-call-readiness",
          priorKnowledge: "intermediate",
          totalMinutes: 45,
          budgetMinutes: 90,
          days: 2,
          minutesPerDay: 45,
          nodeCount: 1,
          totalNodeCount: 1,
          preferredStudio: "instrument",
          allowDynamicStudioSwitch: true,
          modeWeights: { explorable: 50, "teach-back": 50 },
          compiledAt: "2026-12-17T10:00:00Z",
          widgetCount: 1,
        },
      ],
    };

    // 1. Single-course static export auto-boots directly into /#/course/<slug> with 3-Studio switcher intact
    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });
    setStaticCatalogLoaderForTest(async () => singleCatalog);
    setCourseRegistrySource({ manifests: {}, widgets: {} });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/courses/raft-safety/manifest.json")) {
          return new Response(JSON.stringify(buildSampleManifest()), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("Not Found", { status: 404 });
      }),
    );

    window.history.replaceState(null, "", "/#/");
    render(<App />);

    await waitFor(() =>
      expect(window.location.hash).toBe("#/course/raft-safety"),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Leader Election Safety" }),
      ).toBeInTheDocument(),
    );
    expect(document.title).toBe("Raft Safety Tutorial");
    // 3-Studio switcher remains intact
    fireEvent.keyDown(window, { key: "3" });
    await waitFor(() =>
      expect(document.documentElement.dataset.design).toBe("spatial"),
    );

    // 2. Multi-course static export renders Academy Catalog Home with search & IndexedDB/storage progress badges
    cleanup();
    const multiCatalog: StaticCatalog = {
      version: "1.0",
      generatedAt: "2026-12-21T08:00:00Z",
      siteTitle: "Platform Engineering Academy",
      defaultStudio: "editorial",
      courses: [
        singleCatalog.courses[0]!,
        {
          slug: "bayesian-ab-testing",
          title: "Bayesian A/B Testing & Stopping Rules",
          goal: "conceptual-fluency",
          priorKnowledge: "intermediate",
          totalMinutes: 90,
          budgetMinutes: 120,
          days: 2,
          minutesPerDay: 60,
          nodeCount: 2,
          totalNodeCount: 2,
          preferredStudio: "editorial",
          allowDynamicStudioSwitch: true,
          modeWeights: { explorable: 60, "active-recall": 40 },
          compiledAt: "2026-12-18T10:00:00Z",
          widgetCount: 1,
        },
      ],
    };
    const raftState = createEmptyCourseState("raft-safety");
    raftState.mastery["election-safety"] = "mastered";
    const bayesianState = createEmptyCourseState("bayesian-ab-testing");
    bayesianState.mastery["beta-conjugate"] = "mastered";

    setStorageAdapterForTest({
      backend: "web",
      loadCourseStateSync: (slug) =>
        slug === "raft-safety" ? raftState : bayesianState,
      loadCourseState: async (slug) =>
        slug === "raft-safety" ? raftState : bayesianState,
      saveCourseState: async () => undefined,
      upsertCourseCatalog: async () => undefined,
      listCourseCatalog: async () => [],
    });
    setStaticCatalogLoaderForTest(async () => multiCatalog);

    window.history.replaceState(null, "", "/#/");
    render(<App />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Platform Engineering Academy" }),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.getByTestId("academy-progress-raft-safety")).toHaveTextContent(
        "Completed · 01/01",
      ),
    );
    expect(
      screen.getByTestId("academy-progress-bayesian-ab-testing"),
    ).toHaveTextContent("In progress · 01/02 (50%)");

    // Live search filters courses cleanly
    fireEvent.change(screen.getByLabelText("Search academy courses"), {
      target: { value: "Bayesian" },
    });
    expect(screen.getByTestId("academy-course-bayesian-ab-testing")).toBeInTheDocument();
    expect(
      screen.queryByTestId("academy-course-raft-safety"),
    ).not.toBeInTheDocument();
  });

  it("exports static websites with privacy toggle, launches local preview server, and round-trips .atelier archives in Desktop mode", async () => {
    const exporterStub: DesktopExporterAdapter = {
      supported: true,
      pickExportOutputFolder: vi.fn(async () => "/tmp/acme-academy-site"),
      pickAtelierArchiveForImport: vi.fn(async () => "/tmp/shared-course.atelier"),
      pickAtelierArchiveSavePath: vi.fn(async () => "/tmp/raft-safety.atelier"),
      exportStaticSite: vi.fn(async (opts) => ({
        outputDir: opts.outputDir,
        siteTitle: opts.siteTitle,
        defaultStudio: opts.defaultStudio ?? undefined,
        coursesExported: opts.courseSlugs.length,
        widgetsTranspiled: 1,
        sanitizedUriCount: opts.sanitizePrivateUris ? 2 : 0,
        durationMs: 14,
        catalogPath: `${opts.outputDir}/courses/catalog.json`,
        indexPath: `${opts.outputDir}/index.html`,
        nojekyllPath: `${opts.outputDir}/.nojekyll`,
        courses: [],
      })),
      startStaticPreview: vi.fn(async (rootDir) => ({
        url: "http://127.0.0.1:49201/",
        port: 49201,
        rootDir,
      })),
      stopStaticPreview: vi.fn(async () => true),
      openStaticPreviewInBrowser: vi.fn(async () => "http://127.0.0.1:49201/"),
      exportAtelierArchive: vi.fn(async (slug, outputPath) => ({
        slug,
        archivePath: outputPath,
        hasRequest: true,
        hasManifest: true,
        widgetCount: 1,
        bytesWritten: 4096,
      })),
      importAtelierArchive: vi.fn(async (_archivePath, overwrite) => ({
        status: (overwrite ? "imported" : "conflict") as
          | "imported"
          | "conflict",
        slug: "raft-safety",
        topic: "Raft Safety & Log Matching",
        hasRequest: true,
        hasManifest: true,
        widgetCount: 1,
        installedPath: "/appdata/courses/raft-safety",
      })),
    };

    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    setDesktopExporterAdapterForTest(exporterStub);
    setDesktopCoursesAdapterForTest({
      listCourses: vi.fn(async () => []),
      readBook: vi.fn(async () => null),
      readChapter: vi.fn(async () => null),
      readManifest: vi.fn(async () => null),
    });

    window.history.replaceState(null, "", "/");
    render(<App />);

    // 1. Open Export Static Website modal
    fireEvent.click(
      await screen.findByRole("button", { name: "Export Static Website" }),
    );
    expect(screen.getByTestId("export-static-site-modal")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Choose Folder…" }));
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Output folder") as HTMLInputElement).value,
      ).toBe("/tmp/acme-academy-site"),
    );

    const privacyToggle = screen.getByLabelText(/Strip internal Slack\/Jira URLs/i);
    expect((privacyToggle as HTMLInputElement).checked).toBe(true);

    // Submit export
    const modal = screen.getByTestId("export-static-site-modal");
    const submitBtn = Array.from(modal.querySelectorAll("button")).find(
      (btn) => btn.getAttribute("type") === "submit",
    )!;
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(screen.getByTestId("export-static-report")).toBeInTheDocument(),
    );
    expect(exporterStub.exportStaticSite).toHaveBeenCalledWith(
      expect.objectContaining({
        courseSlugs: ["raft-safety"],
        outputDir: "/tmp/acme-academy-site",
        sanitizePrivateUris: true,
      }),
    );
    expect(screen.getByTestId("export-static-report")).toHaveTextContent(
      "Stripped 2 internal citation URIs",
    );

    // Start local static HTTP preview server
    fireEvent.click(
      screen.getByRole("button", { name: "Preview Local Static Site" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("preview-server-url")).toHaveTextContent(
        "http://127.0.0.1:49201/",
      ),
    );
    expect(exporterStub.openStaticPreviewInBrowser).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Stop Preview" }));
    await waitFor(() =>
      expect(exporterStub.stopStaticPreview).toHaveBeenCalled(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // 2. Export .atelier archive from Home course row
    fireEvent.click(screen.getByRole("button", { name: "Export .atelier" }));
    await waitFor(() =>
      expect(screen.getByTestId("atelier-archive-notice")).toHaveTextContent(
        'Exported "raft-safety"',
      ),
    );

    // 3. Import .atelier archive with conflict -> overwrite confirmation
    fireEvent.click(screen.getByRole("button", { name: "Import .atelier" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Overwrite “raft-safety”/i }),
      ).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Overwrite “raft-safety”/i }),
    );
    await waitFor(() =>
      expect(exporterStub.importAtelierArchive).toHaveBeenCalledWith(
        "/tmp/shared-course.atelier",
        true,
      ),
    );

    // 4. Verify TauriDesktopExporterAdapter IPC command wiring
    const invokeSpy = vi.fn(async () => ({}) as never);
    const tauriAdapter = new TauriDesktopExporterAdapter(invokeSpy);
    await tauriAdapter.exportStaticSite({
      courseSlugs: ["raft-safety"],
      outputDir: "/tmp/out",
      siteTitle: "Test",
      defaultStudio: "instrument",
      sanitizePrivateUris: true,
    });
    expect(invokeSpy).toHaveBeenCalledWith("export_static_site", {
      options: {
        courseSlugs: ["raft-safety"],
        outputDir: "/tmp/out",
        siteTitle: "Test",
        defaultStudio: "instrument",
        sanitizePrivateUris: true,
      },
    });
  });

  it("keeps course compilation running in the background across navigation, shows live Home progress, and re-attaches without restarting", async () => {
    let emitEvent: ((ev: CompileEvent) => void) | null = null;
    let resolveDone: (() => void) | null = null;
    const cancelSpy = vi.fn();
    const startCompileSpy = vi.fn(
      (_request: CourseRequest, onEvent: (ev: CompileEvent) => void) => {
        emitEvent = onEvent;
        const done = new Promise<void>((resolve) => {
          resolveDone = resolve;
        });
        return { cancel: cancelSpy, done };
      },
    );

    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    setCompilerAdapterForTest({
      startBlueprintCompile: vi.fn(),
      startChapterCompile: vi.fn(),
      loadBookBlueprint: vi.fn(async () => null),
      saveBookBlueprint: vi.fn(),
      mode: "tauri",
      canCompile: true,
      saveCourseRequest: vi.fn(async (req: CourseRequest) => ({
        status: "saved" as const,
        path: `courses/${req.slug}/request.json`,
      })),
      startCourseCompile: startCompileSpy,
    });
    const listCoursesMock = vi.fn(async () => []);
    setDesktopCoursesAdapterForTest({
      listCourses: listCoursesMock,
      readBook: vi.fn(async () => null),
      readChapter: vi.fn(async () => null),
      readManifest: vi.fn(async () => null),
    });
    setCourseRegistrySource({ manifests: {}, widgets: {} });

    window.history.replaceState(null, "", "/new");
    render(<App />);

    fireEvent.change(screen.getByLabelText("Topic"), {
      target: { value: "Distributed Tracing Internals" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Start compile stream" }),
    );
    expect(startCompileSpy).toHaveBeenCalledTimes(1);

    // Emit initial progress event while on /new
    act(() => {
      emitEvent!({
        kind: "progress",
        slug: "distributed-tracing-internals",
        phase: "PlanningDAG",
        stage: "planning-dag",
        percent: 45,
        message: "Planning ConceptNode DAG (3d x 45m).",
        timestamp: "1",
      });
    });
    await waitFor(() =>
      expect(screen.getByText("45%")).toBeInTheDocument(),
    );

    // Navigate back to Home — compilation MUST NOT cancel
    fireEvent.click(screen.getByRole("link", { name: "← Courses" }));
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(cancelSpy).not.toHaveBeenCalled();

    // Home page displays live background build indicator AND live card progress
    expect(screen.getByTestId("home-background-builds")).toBeInTheDocument();
    expect(
      screen.getByTestId("bg-compile-job-distributed-tracing-internals"),
    ).toHaveTextContent("COMPILING · DAG");
    expect(
      screen.getByTestId("bg-compile-job-distributed-tracing-internals"),
    ).toHaveTextContent("45%");

    // Background event arrives while user is on Home
    act(() => {
      emitEvent!({
        kind: "progress",
        slug: "distributed-tracing-internals",
        phase: "SynthesizingWidgets",
        stage: "synthesizing-widgets",
        percent: 72,
        message: "Authoring TraceWaterfallSim.tsx",
        timestamp: "2",
      });
    });
    await waitFor(() =>
      expect(
        screen.getByTestId("bg-compile-job-distributed-tracing-internals"),
      ).toHaveTextContent("72%"),
    );
    expect(
      screen.getByTestId("studio-course-distributed-tracing-internals"),
    ).toHaveTextContent("Compiling · 72%");

    // Navigate to Settings — floating background status pill appears
    fireEvent.click(screen.getByRole("link", { name: "Settings" }));
    await waitFor(() => expect(window.location.pathname).toBe("/settings"));
    const pill = screen.getByTestId("background-compile-pill");
    expect(pill).toHaveTextContent("Distributed Tracing Internals");
    expect(pill).toHaveTextContent("72%");

    // Clicking the pill re-attaches to the SAME live compile stream without restarting
    fireEvent.click(pill.querySelector("button")!);
    await waitFor(() => expect(window.location.pathname).toBe("/new"));
    expect(startCompileSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("compiler-stream-log")).toHaveTextContent(
      "Authoring TraceWaterfallSim.tsx",
    );
    expect(
      screen.getByRole("button", { name: "Compiling…" }),
    ).toBeDisabled();

    // Navigate back to Home and finish compilation in the background
    fireEvent.click(screen.getByRole("link", { name: "← Courses" }));
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    const refreshesBeforeDone = listCoursesMock.mock.calls.length;

    act(() => {
      emitEvent!({
        kind: "completed",
        slug: "distributed-tracing-internals",
        manifestPath: "courses/distributed-tracing-internals/manifest.json",
        message: "Course compiled and verified.",
        timestamp: "3",
      });
      resolveDone!();
    });

    await waitFor(() =>
      expect(
        screen.getByTestId("bg-compile-job-distributed-tracing-internals"),
      ).toHaveTextContent("READY · COMPILE COMPLETE"),
    );
    await waitFor(() =>
      expect(listCoursesMock.mock.calls.length).toBeGreaterThan(
        refreshesBeforeDone,
      ),
    );
    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it("allows website export when the library only has books", async () => {
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    setCourseRegistrySource({ manifests: {}, widgets: {} });
    setDesktopCoursesAdapterForTest({
      listCourses: vi.fn(async () => [
        {
          slug: "only-book",
          hasRequest: true,
          hasManifest: false,
          hasBook: true,
          widgetCount: 0,
          updatedAt: "2026-12-24T10:00:00Z",
        },
      ]),
      readBook: vi.fn(async () => null),
      readChapter: vi.fn(async () => null),
      readManifest: vi.fn(async () => null),
    });
    window.history.replaceState(null, "", "/");
    render(<App />);
    await screen.findByTestId("studio-course-only-book");
    expect(screen.getByRole("button", { name: "Export Static Website" })).toBeEnabled();
  });

  it("does not call a staged browser request compiled, and offers drafts for editing", async () => {
    const saved = { ...SAMPLE_REQUEST, slug: "saved-draft", topic: "Saved Draft Topic" };
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: false });
    setCourseRegistrySource({ manifests: {}, widgets: {} });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          courses: [
            { slug: saved.slug, hasRequest: true, hasManifest: false, topic: saved.topic, request: saved },
          ],
        }),
      ),
    );
    const adapter = new ViteDevCompilerAdapter();
    adapter.startCourseCompile = (request, onEvent) => {
      onEvent({
        kind: "completed",
        slug: request.slug,
        manifestPath: `courses/${request.slug}/manifest.json`,
        message: "Request staged.",
        timestamp: "1",
      });
      return { cancel: () => undefined, done: Promise.resolve() };
    };
    setCompilerAdapterForTest(adapter);

    window.history.replaceState(null, "", "/new");
    render(<App />);
    fireEvent.change(screen.getByLabelText("Topic"), {
      target: { value: "Kafka Rebalancing" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Start compile stream" }));

    expect(await screen.findByText("INPUTS STAGED")).toBeInTheDocument();
    expect(screen.getByLabelText("Compile command")).toHaveValue(
      "@curriculum-compiler Compile courses/kafka-rebalancing/request.json",
    );
    expect(screen.queryByText("Open compiled studio →")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Library" }));
    expect(await screen.findByTestId("bg-compile-job-kafka-rebalancing")).toHaveTextContent(
      "RUN IN YOUR CODING AGENT",
    );
    expect(screen.getByTestId("studio-course-kafka-rebalancing")).toHaveTextContent("Draft");
    expect(screen.getByTestId("home-active-provider")).toHaveTextContent("Coding agent");

    const draftCard = await screen.findByTestId("studio-course-saved-draft");
    fireEvent.click(within(draftCard).getByRole("button", { name: "Edit request" }));
    expect(await screen.findByLabelText("Topic")).toHaveValue("Saved Draft Topic");
    vi.unstubAllGlobals();
  });

  it("asks before removing an MCP server and does not claim browser tools are missing", async () => {
    const server = {
      id: "github",
      command: "npx",
      args: [],
      envKeys: [],
      missingEnvVars: [],
      transport: "stdio" as const,
      policy: "read-only" as const,
    };
    const removeServer = vi.fn(async () => true);
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: false });
    setMcpConfigAdapterForTest({
      listServers: vi.fn(async () => [server]),
      saveServer: vi.fn(),
      removeServer,
      probeServer: vi.fn(),
    });
    window.history.replaceState(null, "", "/settings");
    render(<App />);

    const row = await screen.findByTestId("mcp-server-github");
    fireEvent.click(within(row).getByRole("button", { name: "Remove" }));
    expect(removeServer).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole("button", { name: "Confirm remove" }));
    expect(removeServer).toHaveBeenCalledWith("github");

    await waitFor(() => expect(screen.getAllByText("Desktop app only")).toHaveLength(4));
    expect(screen.queryByText("Not installed")).not.toBeInTheDocument();
    setMcpConfigAdapterForTest(null);
  });

  it("renders multi-chapter Interactive Books with chapter/project metadata in StaticAcademyHome", async () => {
    const academyCatalog: StaticCatalog = {
      version: "1.0",
      generatedAt: "2026-12-24T12:00:00Z",
      siteTitle: "Atelier Engineering Academy",
      defaultStudio: "editorial",
      courses: [
        {
          slug: "dsa-visual-mastery",
          format: "book",
          title: "Algorithms & Data Structures: Visual Intuition to Mastery",
          goal: "build-from-scratch",
          priorKnowledge: "intermediate",
          totalMinutes: 1050,
          budgetMinutes: 1260,
          days: 28,
          minutesPerDay: 45,
          nodeCount: 6,
          totalNodeCount: 12,
          preferredStudio: "editorial",
          allowDynamicStudioSwitch: true,
          modeWeights: { explorable: 30, "deliberate-practice": 30 },
          compiledAt: "2026-12-24T10:00:00Z",
          widgetCount: 2,
          chapterCount: 4,
          compiledChapterCount: 2,
          projectCount: 2,
        },
        {
          slug: "raft-safety",
          format: "sprint",
          title: "Raft Safety & Log Matching",
          goal: "on-call-readiness",
          priorKnowledge: "intermediate",
          totalMinutes: 45,
          budgetMinutes: 90,
          days: 2,
          minutesPerDay: 45,
          nodeCount: 1,
          totalNodeCount: 1,
          preferredStudio: "instrument",
          allowDynamicStudioSwitch: true,
          modeWeights: { explorable: 50, "teach-back": 50 },
          compiledAt: "2026-12-17T10:00:00Z",
          widgetCount: 1,
        },
      ],
    };

    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });
    setStaticCatalogLoaderForTest(async () => academyCatalog);

    window.history.replaceState(null, "", "/#/");
    render(<App />);

    const bookRow = await screen.findByTestId(
      "academy-course-dsa-visual-mastery",
    );
    expect(
      screen.getByTestId("academy-book-badge-dsa-visual-mastery"),
    ).toHaveTextContent("Book");
    expect(bookRow).toHaveTextContent("02/04 chapters");
    expect(bookRow).toHaveTextContent("06 lessons");
    expect(bookRow).toHaveTextContent("02 projects");

    // Searching "book" filters down to Interactive Books cleanly
    fireEvent.change(screen.getByLabelText("Search academy courses"), {
      target: { value: "book" },
    });
    expect(
      screen.getByTestId("academy-course-dsa-visual-mastery"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("academy-course-raft-safety"),
    ).not.toBeInTheDocument();
  });
});
