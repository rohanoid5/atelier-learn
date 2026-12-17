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
        ultralearning: 20,
        "make-it-stick": 20,
        "deliberate-practice": 20,
        explorable: 20,
        "teach-back": 0,
        "bloom-2sigma": 10, // Sums to 90 != 100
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
});
