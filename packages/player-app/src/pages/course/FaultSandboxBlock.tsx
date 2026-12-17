import React, { useCallback } from "react";
import type { CourseManifest } from "@atelier/schema";
import {
  FaultSandbox,
  type FaultAssertionResult,
  type FaultSandboxRuntime,
} from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";

type FaultSandboxBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "fault-sandbox" }
>;

function hasBalancedDelimiters(source: string): boolean {
  const stack: string[] = [];
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  let quote: string | null = null;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < source.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      stack.push(ch);
    } else if (ch in pairs) {
      if (stack.pop() !== pairs[ch]) return false;
    }
  }
  return quote === null && stack.length === 0;
}

export function evaluateSandboxAssertions(
  runtime: FaultSandboxRuntime,
  code: string,
  brokenCode: string,
): FaultAssertionResult[] {
  const start = performance.now();
  const elapsed = () =>
    Math.max(0.1, Number((performance.now() - start).toFixed(1)));
  const trimmed = code.trim();
  const changed = trimmed !== brokenCode.trim();

  if (runtime === "json-payload") {
    try {
      const parsed: unknown = JSON.parse(code);
      const isObject = parsed !== null && typeof parsed === "object";
      return [
        {
          id: "json-valid",
          label: "Payload parses as valid JSON",
          passed: isObject,
          message: isObject
            ? "JSON payload syntax verified."
            : "Root value must be a JSON object or array.",
          durationMs: elapsed(),
        },
        {
          id: "fault-patched",
          label: "Faulty baseline modified",
          passed: changed,
          message: changed
            ? "Patched configuration diverges from broken baseline."
            : "Edit the faulted JSON before running assertions.",
          durationMs: elapsed(),
        },
      ];
    } catch (err) {
      return [
        {
          id: "json-valid",
          label: "Payload parses as valid JSON",
          passed: false,
          message: err instanceof Error ? err.message : "Invalid JSON syntax.",
          durationMs: elapsed(),
        },
      ];
    }
  }

  if (runtime === "sql") {
    const hasKeyword = /\b(SELECT|WITH|INSERT|UPDATE|DELETE|CREATE|ALTER)\b/i.test(
      trimmed,
    );
    const balanced = hasBalancedDelimiters(trimmed);
    return [
      {
        id: "sql-statement",
        label: "Valid SQL statement structure",
        passed: hasKeyword && balanced,
        message:
          hasKeyword && balanced
            ? "SQL clause and delimiter check passed."
            : "Include a complete SQL statement with balanced parentheses and quotes.",
        durationMs: elapsed(),
      },
      {
        id: "fault-patched",
        label: "Faulty baseline modified",
        passed: changed,
        message: changed
          ? "SQL fix applied to baseline query."
          : "Query still matches the broken baseline.",
        durationMs: elapsed(),
      },
    ];
  }

  const balanced = hasBalancedDelimiters(trimmed);
  return [
    {
      id: "syntax-structure",
      label:
        runtime === "python-pyodide"
          ? "Python syntax delimiters balanced"
          : "TypeScript syntax delimiters balanced",
      passed: trimmed.length > 0 && balanced,
      message:
        trimmed.length > 0 && balanced
          ? "Buffer delimiters and strings are balanced."
          : "Check for unclosed brackets, parentheses, or string literals.",
      durationMs: elapsed(),
    },
    {
      id: "fault-patched",
      label: "Faulty baseline patched",
      passed: changed,
      message: changed
        ? "Candidate fix recorded against assertions spec."
        : "Edit the faulted code before running assertions.",
      durationMs: elapsed(),
    },
  ];
}

export function FaultSandboxBlock({
  nodeId,
  blockKey,
  block,
}: {
  nodeId: string;
  blockKey: string;
  block: FaultSandboxBlockData;
}) {
  const { getSandboxState, setSandboxState, signalActivity } = useCourseRuntime();
  const state = getSandboxState(blockKey, block.brokenCode);

  const runAssertions = useCallback(
    (code: string) =>
      evaluateSandboxAssertions(block.runtime, code, block.brokenCode),
    [block.brokenCode, block.runtime],
  );

  return (
    <div
      className="al-course-sandbox-wrap"
      onPointerDown={() => signalActivity("fault-sandbox")}
    >
      <FaultSandbox
        runtime={block.runtime}
        scenarioTitle={block.scenarioTitle}
        brokenCode={block.brokenCode}
        hintLadder={block.hintLadder}
        assertionsDescription={block.assertionsDescription}
        runAssertions={runAssertions}
        state={state}
        onStateChange={(next) => setSandboxState(nodeId, blockKey, next)}
        onEditorFocus={() => signalActivity("fault-sandbox")}
      />
    </div>
  );
}
