import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bookFixture from "../../../schema/fixtures/retrieval-foundations/book.json";
import chapterFixture from "../../../schema/fixtures/retrieval-foundations/chapters/ch-01-lexical-search/manifest.json";
import { App } from "../App";
import { EMPTY_FLAG_STATE, initializeFlags } from "../flags";
import {
  setCompilerAdapterForTest,
  type ChapterCompileRequest,
  type CompileEvent,
  type CompilerAdapter,
} from "../platform/compiler";
import {
  auditMilestoneLocally,
  setProjectWorkspaceAdapterForTest,
  type ProjectWorkspaceAdapter,
} from "../platform/projectWorkspace";
import { buildProgressBackupBundle, importProgressBackupJson } from "./progressBackup";
import { resetCompileManagerForTest } from "./compileManager";
import { setCourseRegistrySource } from "./courseRegistry";
import { loadCourseStateSync } from "./persistence";

const SLUG = "retrieval-foundations";
const ROOT = `../../../../courses/${SLUG}`;
const CH2 = "ch-02-dense-retrieval";

const chapterTwo = {
  ...chapterFixture,
  chapterId: CH2,
  citations: [],
  calibrationQuestions: [],
  nodes: ["embedding-geometry", "ann-indexes"].map((id, i) => ({
    id,
    title: i === 0 ? "Embedding Geometry" : "Approximate Nearest Neighbors",
    dayIndex: 1,
    estimatedMinutes: 40,
    prerequisites: [],
    activeModes: [],
    position: { x: i * 300, y: 0 },
    blocks: [{ kind: "prose", markdown: `Compiled prose for ${id}.` }],
  })),
};

function publish(chapterTwoReady = false) {
  setCourseRegistrySource({
    manifests: {},
    widgets: {},
    books: { [`${ROOT}/book.json`]: bookFixture },
    chapters: {
      [`${ROOT}/chapters/ch-01-lexical-search/manifest.json`]: async () => chapterFixture,
      ...(chapterTwoReady
        ? { [`${ROOT}/chapters/${CH2}/manifest.json`]: async () => chapterTwo }
        : {}),
    },
  });
}

let compiled: ChapterCompileRequest[] = [];

const compiler: CompilerAdapter = {
  mode: "tauri",
  canCompile: true,
  saveCourseRequest: vi.fn(),
  startCourseCompile: vi.fn(),
  startBlueprintCompile: vi.fn(),
  loadBookBlueprint: vi.fn(async () => null),
  saveBookBlueprint: vi.fn(),
  startChapterCompile(request, onEvent: (event: CompileEvent) => void) {
    compiled.push(request);
    publish(true);
    onEvent({
      kind: "completed",
      slug: request.slug,
      manifestPath: "manifest.json",
      message: "Chapter compiled.",
      timestamp: "",
    });
    return { cancel: () => undefined, done: Promise.resolve() };
  },
};

async function openBook(search = "") {
  window.history.replaceState(null, "", `/course/${SLUG}${search}`);
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: /./ });
}

const heading = (name: string) => screen.findByRole("heading", { level: 1, name });

describe("Interactive Book player", () => {
  beforeEach(() => {
    window.localStorage.clear();
    compiled = [];
    document.documentElement.dataset.design = "editorial";
    window.innerWidth = 1440;
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    publish();
    setCompilerAdapterForTest(compiler);
  });

  afterEach(() => {
    cleanup();
    initializeFlags("stable", EMPTY_FLAG_STATE);
    resetCompileManagerForTest();
    setCompilerAdapterForTest(null);
    setProjectWorkspaceAdapterForTest(null);
    setCourseRegistrySource(null);
    window.history.replaceState(null, "", "/");
  });

  it("keeps the last Book page across visits without overriding explicit links", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    await openBook();
    await heading("The Inverted Index");
    fireEvent.click(screen.getByRole("button", { name: /Next · 1.2/ }));
    await heading("BM25 Scoring");
    cleanup();
    await openBook();
    await heading("BM25 Scoring");
    cleanup();
    await openBook("?node=ch-01-lexical-search::inverted-index");
    await heading("The Inverted Index");
  });

  it("advances the plan after manual completion without crediting chapter mastery", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ courses: [] }))));
    try {
      await openBook();
      await heading("The Inverted Index");
      fireEvent.click(screen.getByRole("button", { name: "Mark complete" }));
      expect(screen.getByText(/MASTERY 00\/02/)).toBeVisible();
      fireEvent.click(screen.getByRole("link", { name: /Courses/ }));
      expect(await screen.findByTestId("home-up-next")).toHaveTextContent("BM25 Scoring");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offers local coaching, a review change and chapter personalization only on request", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    const key = "ch-01-lexical-search::inverted-index";
    await openBook(`?node=${key}`);
    fireEvent.click(await screen.findByRole("button", { name: /Every document, but faster/ }));
    expect(loadCourseStateSync(SLUG).learnerProfile.misconceptions).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Add to watchlist" }));
    expect(loadCourseStateSync(SLUG).learnerProfile.misconceptions).toEqual(["Every document, but faster"]);
    fireEvent.click(screen.getByRole("button", { name: /Only documents in the two/ }));
    const scheduled = loadCourseStateSync(SLUG).spacedReviews[key]!;
    expect(screen.queryByTestId("mentor-sidebar")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("mentor-toggle-btn"));
    fireEvent.click(screen.getByText("Learning signals & suggestions"));
    fireEvent.change(screen.getByLabelText("Confidence"), { target: { value: "low" } });
    expect(screen.getByText(/despite low confidence/)).toBeVisible();
    expect(loadCourseStateSync(SLUG).spacedReviews[key]).toEqual(scheduled);
    fireEvent.click(screen.getByRole("button", { name: "Move review to tomorrow" }));
    const earlier = loadCourseStateSync(SLUG).spacedReviews[key]!;
    expect(Date.parse(earlier.nextReviewAt!)).toBeLessThan(Date.parse(scheduled.nextReviewAt!));
    expect(earlier.history).toEqual([]);
    expect(earlier.stage).toBe(scheduled.stage);
    fireEvent.change(screen.getByLabelText("Practice in future chapters"), { target: { value: "reinforce" } });
    expect(compiled).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Close Mentor sidebar" }));
    fireEvent.click(screen.getByRole("button", { name: /Next · 1.2/ }));
    await heading("BM25 Scoring");
    const run = screen.getByRole("button", { name: "Run Assertions" });
    fireEvent.click(run);
    expect(screen.queryByText(/Try a smaller case/)).not.toBeInTheDocument();
    fireEvent.click(run);
    expect(screen.getByText(/Try a smaller case/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show next hint" }));
    expect(screen.getByText("Which parameter controls length normalization?")).toBeVisible();
    fireEvent.change(screen.getByLabelText(/Long documents always win code editor/), {
      target: { value: '{"b":0.75}' },
    });
    fireEvent.click(run);
    expect(screen.getByText(/Chapter complete/)).toBeVisible();
    expect(screen.queryByText(/Try a smaller case/)).not.toBeInTheDocument();
    expect(compiled).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Compile in background" }));
    expect(compiled[0]?.learnerContext.priorChapters[0]?.practiceFocus).toEqual([
      { lesson: "The Inverted Index", focus: "reinforce" },
    ]);
    expect(JSON.stringify(compiled[0])).not.toContain("confidence");
    await waitFor(() => expect(screen.queryByTestId("next-chapter-offer")).not.toBeInTheDocument());
  });

  it("links a milestone to a lesson without awarding mastery and lets the learner unlink it", async () => {
    initializeFlags("dev", EMPTY_FLAG_STATE);
    await openBook("?project=proj-01-eval-harness");
    await heading("Retrieval Eval Harness");
    const select = screen.getByLabelText(/Which lesson did you apply/);
    const lesson = "ch-01-lexical-search::inverted-index";
    fireEvent.change(select, { target: { value: lesson } });
    const links = () => Object.values(loadCourseStateSync(SLUG).projectWorkspaces["proj-01-eval-harness"]!.milestoneResults);
    expect(links()[0]?.appliedLessonId).toBe(lesson);
    expect(loadCourseStateSync(SLUG).mastery[lesson]).toBeUndefined();
    const backup = await buildProgressBackupBundle([SLUG]);
    expect(backup.courses[SLUG]?.projectWorkspaces["proj-01-eval-harness"]?.milestoneResults).toEqual(
      expect.objectContaining({ [bookFixture.projects[0]!.milestones[0]!.id]: expect.objectContaining({ appliedLessonId: lesson }) }),
    );
    fireEvent.change(select, { target: { value: "" } });
    expect(links()[0]?.appliedLessonId).toBeUndefined();
  });

  it("pages one lesson at a time through lessons, projects, and planned chapters", async () => {
    await openBook();
    await heading("The Inverted Index");
    expect(screen.queryByText(/BM25 rewards repeated terms/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Next · 1.2/ }));
    await heading("BM25 Scoring");
    fireEvent.click(screen.getByRole("button", { name: /Next · P1/ }));
    await heading("Retrieval Eval Harness");
    expect(screen.getByText(/Best started after you finish “Lexical Search”/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Next · 2.1/ }));
    await heading("Embedding Geometry");
    expect(screen.getByRole("button", { name: "Compile Chapter" })).toBeInTheDocument();
    expect(window.location.search).toContain(encodeURIComponent(`${CH2}::embedding-geometry`));
  });

  it("compiles a planned chapter with learner results and opens it when done", async () => {
    await openBook("?node=ch-01-lexical-search::inverted-index");
    fireEvent.click(await screen.findByRole("button", { name: /Every document, but faster/ }));
    fireEvent.click(screen.getByRole("button", { name: /Only documents in the two/ }));
    await waitFor(() =>
      expect(loadCourseStateSync(SLUG).mastery["ch-01-lexical-search::inverted-index"]).toBe(
        "mastered",
      ),
    );
    expect(screen.queryByTestId("next-chapter-offer")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Next · 1.2/ }));
    await heading("BM25 Scoring");
    fireEvent.click(screen.getByRole("button", { name: "Mark node mastered" }));
    const offer = await screen.findByTestId("next-chapter-offer");
    fireEvent.click(within(offer).getByRole("button", { name: "Compile in background" }));

    expect(compiled).toHaveLength(1);
    expect(compiled[0]).toMatchObject({
      slug: SLUG,
      chapterId: CH2,
      learnerContext: {
        priorChapters: [
          {
            masteryPercent: 100,
            weakSpots: [
              { lesson: "The Inverted Index", reason: "Took 2 attempts on a recall question" },
            ],
          },
        ],
      },
    });

    fireEvent.click(await screen.findByRole("button", { name: /Next · P1/ }));
    await heading("Retrieval Eval Harness");
    fireEvent.click(screen.getByRole("button", { name: /Next · 2.1/ }));
    expect(await screen.findByText("Compiled prose for embedding-geometry.")).toBeInTheDocument();
  });

  it("keeps calibration and mastery separate for each chapter", async () => {
    publish(true);
    await openBook("?node=ch-01-lexical-search::inverted-index");
    fireEvent.click(await screen.findByRole("button", { name: "Skip calibration" }));
    await waitFor(() =>
      expect(loadCourseStateSync(SLUG).chapterCalibration).toEqual({
        "ch-01-lexical-search": { completed: false, skipped: true, answers: {} },
      }),
    );
    expect(loadCourseStateSync(SLUG).activeChapterId).toBe("ch-01-lexical-search");
    expect(loadCourseStateSync(SLUG).calibration.skipped).toBe(false);
  });

  it("filters the Instrument tree to unsolved lessons and steps across chapters with J", async () => {
    await openBook("?studio=instrument&node=ch-01-lexical-search::bm25-scoring");
    await heading("BM25 Scoring");
    fireEvent.click(screen.getByRole("button", { name: "Mark node mastered" }));
    fireEvent.click(screen.getByRole("button", { name: "Unsolved / Weak Spots" }));
    const tree = screen.getByRole("navigation", { name: "Chapters and lessons" });
    expect(within(tree).getByText("The Inverted Index")).toBeInTheDocument();
    expect(within(tree).queryByText("BM25 Scoring")).not.toBeInTheDocument();
    expect(within(tree).queryByText("Dense Retrieval")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "j" });
    await heading("Retrieval Eval Harness");
    fireEvent.keyDown(window, { key: "j" });
    await heading("Embedding Geometry");
  });

  it("moves between the Spatial book map and a chapter without losing the lesson", async () => {
    await openBook("?studio=spatial");
    const crumbs = await screen.findByRole("navigation", { name: "Book level" });
    expect(within(crumbs).getByRole("button", { name: "Book Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    fireEvent.click(screen.getByRole("button", { name: /CH 01.*Lexical Search/ }));
    expect(await within(crumbs).findByText("CH 01 Lexical Search")).toBeInTheDocument();
    const sheet = await screen.findByRole("article", { name: /The Inverted Index/ });
    expect(sheet).toBeInTheDocument();

    act(() => {
      fireEvent.keyDown(window, { key: "1" });
    });
    await heading("The Inverted Index");
  });

  it("opens the Multi-Project Hub, persists milestone checklists/notes, runs allowlisted tests, and audits git diff", async () => {
    const mockDiff = {
      workspacePath: "/tmp/eval-harness",
      isGitRepo: true,
      branch: "main",
      changedFiles: ["metrics.py"],
      diffStat: "1 changed file",
      diffText:
        "+def recall_and_mrr(queries, hits):\n+    if len(hits) == 0:\n+        return 0.0\n+    return 1.0\n",
      truncated: false,
      totalBytes: 94,
    };

    const mockWorkspaceAdapter: ProjectWorkspaceAdapter = {
      mode: "vite-dev",
      canUseLocalWorkspace: true,
      pickWorkspaceDirectory: vi.fn(async () => null),
      inspectWorkspace: vi.fn(async (localPath: string) => ({
        canonicalPath: localPath,
        exists: true,
        isGitRepo: true,
        gitBranch: "main",
        detectedRunners: ["pytest" as const],
        fileCount: 6,
        topEntries: ["README.md", "metrics.py"],
      })),
      scaffoldWorkspace: vi.fn(async ({ localPath }) => ({
        workspacePath: localPath,
        createdFiles: ["README.md", "MILESTONES.md", "solution.py"],
        skippedFiles: [],
      })),
      runTests: vi.fn(({ runner }, onEvent) => {
        onEvent({
          kind: "started",
          runner,
          commandLabel: "pytest",
          workspacePath: "/tmp/eval-harness",
          timestamp: "2026-12-23T12:00:00Z",
        });
        onEvent({
          kind: "output",
          stream: "stdout",
          chunk: "2 passed in 0.04s\n",
          timestamp: "2026-12-23T12:00:01Z",
        });
        const record = {
          runner,
          commandLabel: "pytest",
          passed: true,
          exitCode: 0,
          output: "2 passed in 0.04s\n",
          durationMs: 42,
          ranAt: "2026-12-23T12:00:01Z",
        };
        onEvent({
          kind: "completed",
          runner,
          commandLabel: "pytest",
          passed: true,
          exitCode: 0,
          output: "2 passed in 0.04s\n",
          durationMs: 42,
          truncated: false,
          timestamp: "2026-12-23T12:00:01Z",
        });
        return { cancel: () => undefined, done: Promise.resolve(record) };
      }),
      collectDiff: vi.fn(async () => mockDiff),
      auditMilestone: vi.fn(async (input) => ({
        diff: mockDiff,
        audit: auditMilestoneLocally(input, mockDiff),
      })),
    };
    setProjectWorkspaceAdapterForTest(mockWorkspaceAdapter);

    await openBook("?node=ch-01-lexical-search::inverted-index");
    await heading("The Inverted Index");
    fireEvent.click(screen.getByRole("button", { name: "Projects (0/1)" }));
    const hub = await screen.findByTestId("book-projects-hub");
    expect(within(hub).getByText("Retrieval Eval Harness")).toBeInTheDocument();
    expect(within(hub).getByText("BEST AFTER CH 01")).toBeInTheDocument();

    // Open project workspace from hub
    fireEvent.click(within(hub).getByRole("button", { name: "Open Workspace →" }));
    await heading("Retrieval Eval Harness");

    // Switch to Milestone 2, check acceptance + rubric, mark complete
    fireEvent.click(screen.getByRole("tab", { name: /M2.*Report Recall@k and MRR/ }));
    fireEvent.click(screen.getByLabelText(/recall@10 and MRR printed/i));
    fireEvent.click(screen.getByLabelText(/Metric code handles queries with no hits/i));
    fireEvent.change(screen.getByLabelText(/Milestone Notes/i), {
      target: { value: "Zero-hit queries return 0.0 MRR." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Mark Milestone Complete" }));

    // Scaffolding into an unlinked folder links it and keeps the list of created files
    const pathInput = screen.getByLabelText("Local workspace folder path");
    fireEvent.change(pathInput, { target: { value: "/tmp/fresh-folder" } });
    fireEvent.click(screen.getByRole("button", { name: "Scaffold Starter Files…" }));
    fireEvent.click(screen.getByRole("button", { name: /^Create .* Starter$/ }));
    await screen.findByText("LINKED");
    await screen.findByTestId("workspace-meta");
    expect(screen.getByText("Created: README.md, MILESTONES.md, solution.py")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unlink" }));
    expect(screen.queryByText(/^Created:/)).not.toBeInTheDocument();

    // Link local folder, run allowlisted tests, and audit git diff
    fireEvent.change(pathInput, { target: { value: "/tmp/eval-harness" } });
    fireEvent.click(screen.getByRole("button", { name: "Link Folder" }));
    await screen.findByTestId("workspace-meta");

    fireEvent.click(screen.getByRole("button", { name: "Run Tests" }));
    expect(await screen.findByTestId("milestone-test-status")).toHaveTextContent("PASS");
    expect(screen.getByTestId("project-test-output")).toHaveTextContent("2 passed in 0.04s");

    fireEvent.click(screen.getByRole("button", { name: "Inspect Diff & Audit Milestone" }));
    expect(await screen.findByTestId("project-audit-report")).toBeInTheDocument();
    expect(screen.getByTestId("milestone-audit-verdict")).toHaveTextContent("READY");

    // Verify persistence and Progress Backup round-trip
    await waitFor(() => {
      const saved = loadCourseStateSync(SLUG).projectWorkspaces["proj-01-eval-harness"];
      expect(saved?.localPath).toBe("/tmp/eval-harness");
      expect(saved?.milestoneResults["metrics"]?.completed).toBe(true);
      expect(saved?.milestoneResults["metrics"]?.lastTestRun?.passed).toBe(true);
      expect(saved?.milestoneResults["metrics"]?.lastAudit?.verdict).toBe("ready");
    });

    const bundle = await buildProgressBackupBundle([SLUG]);
    expect(bundle.courses[SLUG]?.projectWorkspaces["proj-01-eval-harness"]?.localPath).toBe(
      "/tmp/eval-harness",
    );
    window.localStorage.clear();
    await importProgressBackupJson(JSON.stringify(bundle));
    expect(
      loadCourseStateSync(SLUG).projectWorkspaces["proj-01-eval-harness"]?.milestoneResults[
        "metrics"
      ]?.completed,
    ).toBe(true);
  });

  it("attaches active book milestone project context in MentorSidebar and saves bonus exercises under chapterId::lessonId", async () => {
    await openBook("?project=proj-01-eval-harness");
    await heading("Retrieval Eval Harness");

    // Open Mentor via toolbar button on a milestone project
    fireEvent.click(screen.getByTestId("mentor-toggle-btn"));
    const mentor = screen.getByTestId("mentor-sidebar");
    expect(within(mentor).getByTestId("mentor-context-strip")).toHaveTextContent(
      /MILESTONE/i,
    );

    // Review stance inspects the active project milestone
    fireEvent.click(within(mentor).getByRole("button", { name: "Review" }));
    fireEvent.click(
      within(mentor).getByRole("button", { name: "Review active milestone" }),
    );
    await waitFor(() =>
      expect(mentor).toHaveTextContent(/Grounded Book Mentor · Review Mode/i),
    );

    // Navigate to a compiled book lesson and save a generated bonus exercise under chapterId::lessonId
    fireEvent.click(
      screen.getByRole("button", { name: /1\.1.*The Inverted Index/i }),
    );
    await heading("The Inverted Index");

    fireEvent.click(within(mentor).getByRole("button", { name: "Exercise" }));
    fireEvent.click(
      within(mentor).getByRole("button", { name: "Edge-case check" }),
    );
    const preview = await within(mentor).findByTestId("mentor-bonus-preview");
    fireEvent.click(within(preview).getByTestId("mentor-save-bonus-btn"));

    await waitFor(() => {
      const saved =
        loadCourseStateSync(SLUG).savedBonusBlocks[
          "ch-01-lexical-search::inverted-index"
        ];
      expect(saved).toHaveLength(1);
    });
  });
});
