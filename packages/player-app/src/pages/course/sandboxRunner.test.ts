import { describe, expect, it } from "vitest";
import bayesianManifest from "../../../../../courses/bayesian-ab-testing/manifest.json";
import rateLimitingManifest from "../../../../../courses/distributed-rate-limiting/manifest.json";
import type { CourseManifest } from "@atelier/schema";
import { evaluateSandboxAssertions, stripTypeScriptToJs } from "./sandboxRunner";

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
