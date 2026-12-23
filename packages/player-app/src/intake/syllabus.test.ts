import { describe, expect, it } from "vitest";
import { validateBookBlueprintSemantics } from "@atelier/schema";
import { EMPTY_DRAFT, buildCourseRequest, withFormat, withTopic } from "./request";
import {
  addChapter,
  addLesson,
  createStarterBlueprint,
  moveChapter,
  removeChapter,
  updateChapter,
  updateLesson,
} from "./syllabus";

const starter = (days = 28) =>
  createStarterBlueprint(
    buildCourseRequest({
      ...withFormat(withTopic(EMPTY_DRAFT, "Graph Algorithms"), "book"),
      days,
    }),
  );

describe("syllabus editing", () => {
  it("creates valid outlines across the whole book budget range", () => {
    for (const days of [7, 28, 84]) {
      expect(validateBookBlueprintSemantics(starter(days), "graph-algorithms")).toEqual([]);
    }
    expect(starter(28).chapters).toHaveLength(4);
  });

  it("drops prerequisites that stop pointing backwards after a reorder", () => {
    const moved = moveChapter(starter(), "ch-02", -1);
    expect(moved.chapters.map((c) => [c.id, c.order, c.prerequisites])).toEqual([
      ["ch-02", 1, []],
      ["ch-01", 2, []],
      ["ch-03", 3, ["ch-02"]],
      ["ch-04", 4, ["ch-03"]],
    ]);
    expect(validateBookBlueprintSemantics(moved)).toEqual([]);
  });

  it("re-attaches projects when their chapter is removed and never reuses its id", () => {
    const removed = removeChapter(starter(), "ch-04");
    expect(removed.projects[0]?.unlocksAfterChapterId).toBe("ch-03");
    expect(validateBookBlueprintSemantics(removed)).toEqual([]);

    let named = starter();
    named = { ...named, chapters: named.chapters.map((c) => ({ ...c, id: `${c.id}-topic`, prerequisites: [] })) };
    expect(addChapter(named).chapters[4]?.id).toBe("ch-05");

    let single = starter();
    for (const id of ["ch-04", "ch-03", "ch-02", "ch-01"]) single = removeChapter(single, id);
    expect(single.chapters).toHaveLength(1);
  });

  it("keeps chapter minutes in step with lessons and preserves planned slack", () => {
    let book = updateChapter(starter(), "ch-01", { estimatedMinutes: 240 });
    const lessons = book.chapters[0]!.lessonOutlines.reduce((s, l) => s + l.estimatedMinutes, 0);
    book = addLesson(book, "ch-01");
    expect(book.chapters[0]!.estimatedMinutes).toBe(260);
    book = updateLesson(book, "ch-01", "lesson-4", { estimatedMinutes: 5 });
    expect(book.chapters[0]!.estimatedMinutes).toBe(240 + 5);
    expect(240 - lessons).toBeGreaterThan(0);
  });
});
