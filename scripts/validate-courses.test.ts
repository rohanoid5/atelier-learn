import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { lintTokenizedColors, validateCourseDirectory } from "./validate-courses";

const tmpDirs: string[] = [];

function makeTempCourse(slug: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atelier-validate-"));
  tmpDirs.push(root);
  const courseDir = path.join(root, slug);
  fs.mkdirSync(courseDir, { recursive: true });
  return courseDir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("validate-courses", () => {
  it("passes tokenized color lint across the real workspace", () => {
    const repoRoot = path.resolve(__dirname, "..");
    expect(lintTokenizedColors(repoRoot)).toEqual([]);
  });

  it("flags modeWeights that do not sum to 100 and DAG prerequisite cycles", () => {
    const courseDir = makeTempCourse("retry-storms");
    const request = {
      slug: "retry-storms",
      topic: "Retry Storms",
      goal: "on-call-readiness",
      timeBudget: { days: 1, minutesPerDay: 30 },
      priorKnowledge: "intermediate",
      modeWeights: {
        "real-world-practice": 20,
        "active-recall": 20,
        "deliberate-practice": 20,
        explorable: 20,
        "teach-back": 0,
        "skip-what-you-know": 10, // Sums to 90 != 100
      },
      sources: {},
    };
    fs.writeFileSync(
      path.join(courseDir, "request.json"),
      JSON.stringify(request, null, 2),
    );

    const manifest = {
      version: "1.0",
      compiledAt: "2026-12-17T00:00:00Z",
      request,
      citations: [],
      calibrationQuestions: [],
      nodes: [
        {
          id: "a",
          title: "Node A",
          dayIndex: 1,
          estimatedMinutes: 20,
          prerequisites: ["b"],
          activeModes: ["explorable"],
          position: { x: 0, y: 0 },
          blocks: [],
        },
        {
          id: "b",
          title: "Node B",
          dayIndex: 1,
          estimatedMinutes: 20,
          prerequisites: ["a"],
          activeModes: ["explorable"],
          position: { x: 300, y: 0 },
          blocks: [],
        },
      ],
      capstone: {
        title: "Capstone",
        brief: "Ship fix",
        estimatedMinutes: 10,
        evaluationRubric: ["Works"],
      },
    };
    fs.writeFileSync(
      path.join(courseDir, "manifest.json"),
      JSON.stringify(manifest, null, 2),
    );

    const issues = validateCourseDirectory(courseDir);
    expect(issues.some((i) => i.message.includes("modeWeights must sum to 100"))).toBe(
      true,
    );
    expect(issues.some((i) => i.message.includes("Prerequisite DAG cycle"))).toBe(
      true,
    );
    expect(issues.some((i) => i.message.includes("exceed time budget"))).toBe(true);
  });

  describe("interactive books", () => {
    const fixture = path.resolve(
      __dirname,
      "../packages/schema/fixtures/retrieval-foundations",
    );

    function copyBook(edit: (book: Record<string, any>) => void = () => {}): string {
      const courseDir = makeTempCourse("retrieval-foundations");
      fs.cpSync(fixture, courseDir, { recursive: true });
      const bookPath = path.join(courseDir, "book.json");
      const book = JSON.parse(fs.readFileSync(bookPath, "utf8"));
      edit(book);
      fs.writeFileSync(bookPath, JSON.stringify(book));
      return courseDir;
    }

    const messages = (courseDir: string) =>
      validateCourseDirectory(courseDir).map((i) => i.message);

    it("accepts a book with one compiled and two planned chapters", () => {
      expect(validateCourseDirectory(fixture)).toEqual([]);
    });

    it("reports ordering, prerequisite, project, and budget errors in book.json", () => {
      const found = messages(
        copyBook((book) => {
          book.chapters[1].order = 5;
          book.chapters[0].prerequisites = ["ch-03-hybrid-ranking"];
          book.projects[0].unlocksAfterChapterId = "ch-99";
          book.request.timeBudget = { days: 7, minutesPerDay: 15 };
        }),
      ).join("\n");
      expect(found).toContain("order must be 2 (got 5)");
      expect(found).toContain('"ch-03-hybrid-ranking" must be an earlier chapter');
      expect(found).toContain('unknown chapter "ch-99"');
      expect(found).toContain("exceed time budget (105m)");
    });

    it("rejects a ready chapter with no manifest and an unplanned lesson gap", () => {
      expect(
        messages(copyBook((book) => (book.chapters[1].status = "ready"))),
      ).toEqual([expect.stringContaining("manifest.json is missing")]);

      const addLesson = (status: string) => (book: Record<string, any>) => {
        book.chapters[0].status = status;
        book.chapters[0].estimatedMinutes = 80;
        book.chapters[0].lessonOutlines.push({
          id: "stemming",
          title: "Stemming",
          estimatedMinutes: 10,
        });
      };
      expect(messages(copyBook(addLesson("ready")))).toEqual([
        'Missing node for planned lesson "stemming"',
      ]);
      expect(messages(copyBook(addLesson("planned")))).toEqual([]);
    });

    it("allows 84-day budgets for books but keeps sprints at 60", () => {
      const withDays = (format: string) => {
        const courseDir = makeTempCourse("retrieval-foundations");
        const request = JSON.parse(
          fs.readFileSync(path.join(fixture, "request.json"), "utf8"),
        );
        request.format = format;
        request.timeBudget.days = 84;
        fs.writeFileSync(path.join(courseDir, "request.json"), JSON.stringify(request));
        return messages(courseDir);
      };
      expect(withDays("book")).toEqual([]);
      expect(withDays("sprint")).toEqual([
        expect.stringContaining("at most 60 days"),
      ]);
    });
  });
});
