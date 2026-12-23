import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BookBlueprint } from "@atelier/schema";
import bookFixture from "../../../../schema/fixtures/retrieval-foundations/book.json";
import { App } from "../../App";
import { setCompilerAdapterForTest, type CompilerAdapter } from "../../platform/compiler";
import { resetCompileManagerForTest } from "../../runtime/compileManager";

const draft: BookBlueprint = {
  ...(bookFixture as BookBlueprint),
  chapters: (bookFixture as BookBlueprint).chapters.map((c) => ({ ...c, status: "planned" })),
};

let disk: BookBlueprint | null = null;
const startChapterCompile = vi.fn<CompilerAdapter["startChapterCompile"]>(() => ({
  cancel: () => undefined,
  done: new Promise(() => undefined),
}));

const compiler: CompilerAdapter = {
  mode: "tauri",
  canCompile: true,
  saveCourseRequest: vi.fn(),
  startCourseCompile: vi.fn(),
  startChapterCompile,
  startBlueprintCompile(request, onEvent) {
    disk = { ...draft, request };
    onEvent({
      kind: "completed",
      slug: request.slug,
      manifestPath: "book.json",
      message: "Syllabus drafted.",
      timestamp: "",
    });
    return { cancel: () => undefined, done: Promise.resolve() };
  },
  loadBookBlueprint: async (slug) => (disk?.request.slug === slug ? disk : null),
  saveBookBlueprint: async (book) => {
    disk = book;
    return { status: "saved", book };
  },
};

beforeEach(() => {
  window.localStorage.clear();
  disk = null;
  startChapterCompile.mockClear();
  setCompilerAdapterForTest(compiler);
  window.history.replaceState(null, "", "/new");
});

afterEach(() => {
  cleanup();
  resetCompileManagerForTest();
  setCompilerAdapterForTest(null);
  window.history.replaceState(null, "", "/");
});

it("drafts a 4-week book, saves the edited syllabus, then compiles Chapter 1", async () => {
  render(<App />);
  fireEvent.click(screen.getByRole("radio", { name: /Interactive Book/ }));
  fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "Retrieval for RAG" } });
  fireEvent.click(screen.getByRole("button", { name: "Draft syllabus with AI" }));

  fireEvent.change(await screen.findByLabelText("Chapter 1 title"), {
    target: { value: "Keyword Search" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Remove chapter 3" }));

  // Clearing a title must block saving rather than write an invalid book.json.
  const save = screen.getByRole("button", { name: "Save and compile Chapter 1" });
  fireEvent.change(screen.getByLabelText("Chapter 2 title"), { target: { value: "" } });
  expect(save).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Chapter 2 (title)");
  fireEvent.change(screen.getByLabelText("Chapter 2 title"), { target: { value: "Vectors" } });
  fireEvent.click(save);

  await waitFor(() => expect(startChapterCompile).toHaveBeenCalledTimes(1));
  expect(startChapterCompile.mock.calls[0]?.[0]).toMatchObject({
    slug: "retrieval-for-rag",
    chapterId: "ch-01-lexical-search",
  });
  expect(disk?.chapters.map((c) => c.title)).toEqual(["Keyword Search", "Vectors"]);
  expect(disk?.request).toMatchObject({ format: "book", timeBudget: { days: 28 } });
});
