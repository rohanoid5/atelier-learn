import { afterEach, describe, expect, it, vi } from "vitest";
import bayesianManifest from "../../../../../courses/bayesian-ab-testing/manifest.json";
import rateLimitingManifest from "../../../../../courses/distributed-rate-limiting/manifest.json";
import type { CourseManifest } from "@atelier/schema";
import {
  setPyodideExecutorForTests,
  type PyodideExecutor,
} from "./pyodideClient";
import {
  evaluateExerciseAssertions,
  evaluateSandboxAssertions,
  stripTypeScriptToJs,
} from "./sandboxRunner";

function extractSandboxes(manifest: CourseManifest) {
  const out: Array<{
    nodeId: string;
    block: Extract<
      CourseManifest["nodes"][number]["blocks"][number],
      { kind: "fault-sandbox" }
    >;
  }> = [];
  for (const node of manifest.nodes) {
    for (const block of node.blocks) {
      if (block.kind === "fault-sandbox") {
        out.push({ nodeId: node.id, block });
      }
    }
  }
  return out;
}

describe("FaultSandbox real execution engine", () => {
  it("strips TypeScript interfaces, parameter types, return types, and exports cleanly", () => {
    const sample = `
export interface Client {
  evalsha(sha: string, numKeys: number, ...args: (string | number)[]): Promise<[number, number]>;
}
export async function check(c: Client, id: string): Promise<{ ok: boolean }> {
  const [flag] = await c.evalsha("abc", 1, id);
  return { ok: flag === 1 };
}
`;
    const { js, exportNames } = stripTypeScriptToJs(sample);
    expect(exportNames).toEqual(["check"]);
    expect(js).not.toContain("interface Client");
    expect(js).not.toContain("Promise<");
    expect(js).toContain("async function check");
  });

  it("fails all compiled course sandboxes on broken baseline or trivial whitespace edits, and passes on referenceSolution", async () => {
    const manifests = [
      rateLimitingManifest as unknown as CourseManifest,
      bayesianManifest as unknown as CourseManifest,
    ];

    const sandboxes = manifests.flatMap(extractSandboxes);
    expect(sandboxes.length).toBeGreaterThanOrEqual(3);

    for (const { nodeId, block } of sandboxes) {
      expect(block.assertions?.length, `${nodeId} assertions`).toBeGreaterThan(0);
      expect(block.referenceSolution, `${nodeId} referenceSolution`).toBeTruthy();

      // Trivial edit (extra newline/comment) MUST fail real assertions
      const trivialEdit =
        block.runtime === "json-payload"
          ? `${block.brokenCode}\n  `
          : `${block.brokenCode}\n// trivial comment`;
      const brokenResults = await evaluateSandboxAssertions(
        block.runtime,
        trivialEdit,
        block.brokenCode,
        block.assertions,
      );
      expect(
        brokenResults.some((r) => !r.passed),
        `${nodeId} should fail trivial edit`,
      ).toBe(true);

      // Reference solution MUST pass 100% of assertions
      const refResults = await evaluateSandboxAssertions(
        block.runtime,
        block.referenceSolution!,
        block.brokenCode,
        block.assertions,
      );
      expect(
        refResults.every((r) => r.passed),
        `${nodeId} reference solution failed: ${JSON.stringify(refResults.filter((r) => !r.passed))}`,
      ).toBe(true);
    }
  });

  it("shadows browser globals inside ts-eval behavioral tests", async () => {
    const results = await evaluateSandboxAssertions(
      "typescript",
      `export function probe() { return typeof window + ":" + typeof fetch + ":" + typeof document; }`,
      "",
      [
        {
          id: "isolated-globals",
          label: "Globals shadowed",
          kind: "ts-eval",
          testCode: `assert(exports.probe() === "undefined:undefined:undefined", "Expected shadowed globals");`,
        },
      ],
    );
    expect(results).toHaveLength(1);
    expect(results[0]?.passed).toBe(true);
  });
});

describe("Python Pyodide & ExerciseSet assertions", () => {
  afterEach(() => {
    setPyodideExecutorForTests(null);
  });

  it("batches py-eval assertions in order, mixes with code-pattern, and ignores apostrophes inside Python # comments", async () => {
    const mockExecutor = vi.fn<PyodideExecutor>(async (_code, tests) =>
      tests.map((t) => ({
        id: t.id,
        label: t.label,
        passed: t.id !== "py-edge",
        message: t.id === "py-edge" ? "Failed on empty list" : "Python assertion passed.",
        durationMs: 1.2,
      })),
    );
    setPyodideExecutorForTests(mockExecutor);

    const pythonCode = `# don't mutate caller's list\ndef double_all(xs):\n    return [x * 2 for x in xs]`;
    const outcome = await evaluateExerciseAssertions(
      "python-pyodide",
      pythonCode,
      "def double_all(xs): return []",
      [
        {
          id: "no-global",
          label: "Uses list comprehension",
          kind: "code-pattern",
          pattern: "\\[.*for\\s+.*in",
        },
        {
          id: "py-basic",
          label: "Doubles [1, 2, 3]",
          kind: "py-eval",
          testCode: "assert double_all([1, 2, 3]) == [2, 4, 6]",
        },
      ],
      [
        {
          id: "py-edge",
          label: "Handles empty input",
          kind: "py-eval",
          testCode: "assert double_all([]) == []",
        },
      ],
    );

    // Visible + hidden py-eval tests were batched into one worker round-trip
    expect(mockExecutor).toHaveBeenCalledTimes(1);
    expect(mockExecutor.mock.calls[0]?.[1].map((t) => t.id)).toEqual([
      "py-basic",
      "py-edge",
    ]);
    expect(outcome.visible.map((r) => [r.id, r.passed])).toEqual([
      ["no-global", true],
      ["py-basic", true],
    ]);
    expect(outcome.hidden.map((r) => [r.id, r.passed])).toEqual([
      ["py-edge", false],
    ]);
  });

  it("splits json-payload visible + hidden assertions cleanly accounting for the json-valid prefix", async () => {
    const outcome = await evaluateExerciseAssertions(
      "json-payload",
      '{"maxRetries": 3, "jitter": "full"}',
      '{"maxRetries": 9}',
      [
        {
          id: "retries",
          label: "maxRetries <= 3",
          kind: "json-field",
          path: "maxRetries",
          op: "lte",
          expected: 3,
        },
      ],
      [
        {
          id: "jitter",
          label: "jitter == full",
          kind: "json-field",
          path: "jitter",
          op: "eq",
          expected: "full",
        },
      ],
    );

    expect(outcome.visible.map((r) => r.id)).toEqual(["json-valid", "retries"]);
    expect(outcome.hidden.map((r) => r.id)).toEqual(["jitter"]);
    expect(outcome.visible.every((r) => r.passed)).toBe(true);
    expect(outcome.hidden.every((r) => r.passed)).toBe(true);
  });
});
