import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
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
import { buildSharedImportMap } from "../runtime/shared/importMap";
import SharedReact, { useState as sharedUseState } from "../runtime/shared/vendor-react";
import * as SharedJsxRuntime from "../runtime/shared/vendor-react-jsx-runtime";
import * as SharedUiPrimitives from "../runtime/shared/ui-primitives";
import { createEmptyCourseState } from "../runtime/persistence";
import { scheduleNodeReview } from "../runtime/spacedReview";
import {
  DisabledCompilerAdapter,
  TauriCompilerAdapter,
  TauriSqliteStorageAdapter,
  ViteDevCompilerAdapter,
  formatRouteHref,
  getCompilerAdapter,
  getStorageAdapter,
  parseHashLocation,
  setCompilerAdapterForTest,
  setPlatformOverridesForTest,
  setStorageAdapterForTest,
  type CompileEvent,
  type SqlDatabaseLike,
} from "./index";

const SAMPLE_REQUEST: CourseRequest = {
  slug: "raft-safety",
  topic: "Raft Safety & Log Matching",
  goal: "on-call-readiness",
  timeBudget: { days: 2, minutesPerDay: 45 },
  priorKnowledge: "intermediate",
  modeWeights: {
    explorable: 30,
    "make-it-stick": 20,
    "deliberate-practice": 20,
    "teach-back": 15,
    "bloom-2sigma": 10,
    ultralearning: 5,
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
            kind: "feynman-challenger",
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
    setDynamicWidgetImporterForTest(null);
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
    setDynamicWidgetImporterForTest(null);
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
    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });

    window.history.replaceState(null, "", "/#/");
    render(<App />);

    expect(screen.getByText("Atelier Learn · Static Player")).toBeInTheDocument();
    expect(screen.getByText("raft-safety")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Configure a custom course/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/MCP settings/i)).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    cleanup();
    window.history.replaceState(null, "", "/#/new");
    render(<App />);
    expect(
      screen.getByRole("heading", {
        name: /Authoring & MCP settings are disabled in Static Player mode/i,
      }),
    ).toBeInTheDocument();

    cleanup();
    window.history.replaceState(null, "", "/#/settings/mcp");
    render(<App />);
    expect(
      screen.getByRole("heading", {
        name: /Authoring & MCP settings are disabled in Static Player mode/i,
      }),
    ).toBeInTheDocument();
  });

  it("renders Static Socratic Self-Check fallback on feynman-challenger when no desktop runtime is present", () => {
    setPlatformOverridesForTest({ appTarget: "static-site", isTauri: false });
    window.history.replaceState(null, "", "/#/course/raft-safety");
    render(<App />);

    expect(screen.getByTestId("feynman-static-fallback")).toBeInTheDocument();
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
    expect(screen.getByTestId("feynman-selfcheck-summary")).toHaveTextContent(
      "02/02 rubric checkpoints detected",
    );

    // Desktop runtime hides the static fallback banner
    cleanup();
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    window.history.replaceState(null, "", "/course/raft-safety");
    render(<App />);
    expect(
      screen.queryByTestId("feynman-static-fallback"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/TEACH-BACK · FEYNMAN CHALLENGER · DESKTOP STUDIO/i),
    ).toBeInTheDocument();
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
              updated_at: "2026-12-17T12:00:00Z",
            },
          ] as unknown as T;
        }
        if (query.includes("FROM mastery_progress")) {
          return [
            { node_id: "election-safety", status: "pre-mastered" },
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
    expect(hydrated?.mastery["election-safety"]).toBe("pre-mastered");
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

  it("renders MCP Settings route in desktop mode", async () => {
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    window.history.replaceState(null, "", "/settings");
    render(<App />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          name: /Read-only MCP sources & runtime adapters/i,
        }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("SQLite (sqlite:atelier.db)")).toBeInTheDocument();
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
});
