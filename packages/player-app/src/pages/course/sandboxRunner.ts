import type { FaultAssertionSpec } from "@atelier/schema";
import type {
  ExerciseRunOutcome,
  FaultAssertionResult,
  FaultSandboxRuntime,
} from "@atelier/ui-primitives";
import { runPythonAssertions } from "./pyodideClient";

const TS_EVAL_TIMEOUT_MS = 2000;

export function hasBalancedDelimiters(source: string): boolean {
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

/**
 * Strips comments outside string/template literals so negated pattern checks
 * (e.g. verifying `Date.now()` was removed) are not fooled by `// FAULT:` comments.
 */
export function stripCodeComments(
  source: string,
  runtime: FaultSandboxRuntime,
): string {
  const out: string[] = [];
  let i = 0;
  const n = source.length;

  while (i < n) {
    const ch = source[i]!;
    const next = i + 1 < n ? source[i + 1]! : "";

    // Preserve string / template literals verbatim
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out.push(ch);
      i += 1;
      while (i < n) {
        const c = source[i]!;
        out.push(c);
        if (c === "\\" && i + 1 < n) {
          out.push(source[i + 1]!);
          i += 2;
          continue;
        }
        i += 1;
        if (c === quote) break;
      }
      continue;
    }

    if (runtime === "python-pyodide" && ch === "#") {
      while (i < n && source[i] !== "\n") i += 1;
      continue;
    }

    if (runtime === "sql" && ch === "-" && next === "-") {
      while (i < n && source[i] !== "\n") i += 1;
      continue;
    }

    if (runtime !== "python-pyodide" && ch === "/" && next === "/") {
      while (i < n && source[i] !== "\n") i += 1;
      continue;
    }

    if (runtime !== "python-pyodide" && ch === "/" && next === "*") {
      i += 2;
      while (i + 1 < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out.push("\n");
        i += 1;
      }
      i += 2;
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

function skipStringLiteral(src: string, start: number): number {
  const quote = src[start]!;
  let i = start + 1;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\" && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (c === quote) return i + 1;
    i += 1;
  }
  return src.length;
}

function skipBalancedBlock(
  src: string,
  start: number,
  openCh: string,
  closeCh: string,
): number {
  let depth = 0;
  let i = start;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = skipStringLiteral(src, i);
      continue;
    }
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i += 1;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      i += 2;
      while (i + 1 < src.length && !(src[i] === "*" && src[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (c === openCh) depth += 1;
    else if (c === closeCh) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return src.length;
}

function skipTypeAnnotation(src: string, start: number, stopChars: string): number {
  let i = start;
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;

  while (i < src.length) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = skipStringLiteral(src, i);
      continue;
    }
    if (c === "(") parenDepth += 1;
    else if (c === ")") {
      if (parenDepth === 0 && stopChars.includes(")")) return i;
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (c === "{") {
      if (
        parenDepth === 0 &&
        braceDepth === 0 &&
        bracketDepth === 0 &&
        angleDepth === 0 &&
        stopChars.includes("{")
      ) {
        // Distinguish function body `{` from an object type literal like `{ allowed: boolean }`
        // by checking if we already saw a type token before `{` (e.g. `Promise<...>` or `Foo`).
        const preceding = src.slice(start, i).trim();
        if (preceding.length > 0 && !/(?:[|&(=]|=>)$/.test(preceding)) {
          return i;
        }
      }
      braceDepth += 1;
    } else if (c === "}") {
      if (braceDepth === 0 && stopChars.includes("}")) return i;
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (c === "[") bracketDepth += 1;
    else if (c === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (c === "<") angleDepth += 1;
    else if (c === ">") {
      if (src[i - 1] === "=") {
        // Arrow `=>`
        if (
          parenDepth === 0 &&
          braceDepth === 0 &&
          bracketDepth === 0 &&
          angleDepth === 0 &&
          stopChars.includes(">")
        ) {
          return i - 1;
        }
      } else {
        angleDepth = Math.max(0, angleDepth - 1);
      }
    } else if (
      parenDepth === 0 &&
      braceDepth === 0 &&
      bracketDepth === 0 &&
      angleDepth === 0
    ) {
      if (stopChars.includes(c)) {
        // Avoid stopping on `=` inside `=>`
        if (c === "=" && src[i + 1] === ">") {
          i += 2;
          continue;
        }
        return i;
      }
    }
    i += 1;
  }
  return i;
}

function stripParamListTypes(paramsInner: string): string {
  const out: string[] = [];
  let i = 0;
  let depth = 0;

  while (i < paramsInner.length) {
    const c = paramsInner[i]!;
    if (c === '"' || c === "'" || c === "`") {
      const end = skipStringLiteral(paramsInner, i);
      out.push(paramsInner.slice(i, end));
      i = end;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") {
      depth += 1;
      out.push(c);
      i += 1;
      continue;
    }
    if (c === ")" || c === "]" || c === "}") {
      depth = Math.max(0, depth - 1);
      out.push(c);
      i += 1;
      continue;
    }
    if (depth === 0 && c === "?" && paramsInner[i + 1] === ":") {
      i = skipTypeAnnotation(paramsInner, i + 2, ",=");
      continue;
    }
    if (depth === 0 && c === ":") {
      i = skipTypeAnnotation(paramsInner, i + 1, ",=");
      continue;
    }
    out.push(c);
    i += 1;
  }

  return out.join("");
}

/**
 * Lightweight zero-dependency TypeScript-to-JavaScript type stripper for
 * self-contained educational FaultSandbox modules.
 */
export function stripTypeScriptToJs(source: string): {
  js: string;
  exportNames: string[];
} {
  const exportNames = new Set<string>();
  const noComments = stripCodeComments(source, "typescript");
  const out: string[] = [];
  let i = 0;
  const n = noComments.length;

  const isIdentStart = (ch: string) => /[A-Za-z_$]/.test(ch);
  const isIdentPart = (ch: string) => /[A-Za-z0-9_$]/.test(ch);

  const readWord = (pos: number): { word: string; end: number } | null => {
    if (pos >= n || !isIdentStart(noComments[pos]!)) return null;
    let end = pos + 1;
    while (end < n && isIdentPart(noComments[end]!)) end += 1;
    return { word: noComments.slice(pos, end), end };
  };

  const skipWs = (pos: number): number => {
    let p = pos;
    while (p < n && /\s/.test(noComments[p]!)) p += 1;
    return p;
  };

  while (i < n) {
    const ch = noComments[i]!;

    if (ch === '"' || ch === "'" || ch === "`") {
      const end = skipStringLiteral(noComments, i);
      out.push(noComments.slice(i, end));
      i = end;
      continue;
    }

    const prevChar = i > 0 ? noComments[i - 1]! : " ";
    const atWordBoundary = !isIdentPart(prevChar) && prevChar !== ".";

    if (atWordBoundary && isIdentStart(ch)) {
      const first = readWord(i)!;

      // Strip `export` keyword and record exported symbol names
      if (first.word === "export") {
        let p = skipWs(first.end);
        const nextWord = readWord(p);
        if (nextWord?.word === "interface") {
          const braceIdx = noComments.indexOf("{", nextWord.end);
          if (braceIdx !== -1) {
            i = skipBalancedBlock(noComments, braceIdx, "{", "}");
            continue;
          }
        }
        if (nextWord?.word === "type") {
          const semi = skipTypeAnnotation(noComments, nextWord.end, ";");
          i = semi < n && noComments[semi] === ";" ? semi + 1 : semi;
          continue;
        }
        if (nextWord?.word === "async") {
          const fnWord = readWord(skipWs(nextWord.end));
          if (fnWord?.word === "function") {
            const nameWord = readWord(skipWs(fnWord.end));
            if (nameWord) exportNames.add(nameWord.word);
          }
        } else if (
          nextWord?.word === "function" ||
          nextWord?.word === "const" ||
          nextWord?.word === "let" ||
          nextWord?.word === "var" ||
          nextWord?.word === "class"
        ) {
          const nameWord = readWord(skipWs(nextWord.end));
          if (nameWord) exportNames.add(nameWord.word);
        }
        i = p;
        continue;
      }

      // Strip non-exported `interface Foo { ... }`
      if (first.word === "interface") {
        const braceIdx = noComments.indexOf("{", first.end);
        if (braceIdx !== -1) {
          i = skipBalancedBlock(noComments, braceIdx, "{", "}");
          continue;
        }
      }

      // Strip non-exported `type Foo = ...;`
      if (first.word === "type") {
        const nameW = readWord(skipWs(first.end));
        if (nameW) {
          const afterName = skipWs(nameW.end);
          if (noComments[afterName] === "=" || noComments[afterName] === "<") {
            const semi = skipTypeAnnotation(noComments, afterName, ";");
            i = semi < n && noComments[semi] === ";" ? semi + 1 : semi;
            continue;
          }
        }
      }

      // Function declarations: strip generic `<T>`, parameter types, and return type
      if (first.word === "function") {
        out.push("function");
        let p = first.end;
        const nameWs = skipWs(p);
        const nameW = readWord(nameWs);
        if (nameW) {
          out.push(noComments.slice(p, nameW.end));
          p = nameW.end;
        }
        const afterNameWs = skipWs(p);
        if (noComments[afterNameWs] === "<") {
          p = skipBalancedBlock(noComments, afterNameWs, "<", ">");
        }
        const parenWs = skipWs(p);
        if (noComments[parenWs] === "(") {
          const parenEnd = skipBalancedBlock(noComments, parenWs, "(", ")");
          const paramsInner = noComments.slice(parenWs + 1, parenEnd - 1);
          out.push(`(${stripParamListTypes(paramsInner)})`);
          p = parenEnd;
          const afterParenWs = skipWs(p);
          if (noComments[afterParenWs] === ":") {
            p = skipTypeAnnotation(noComments, afterParenWs + 1, "{");
            out.push(" ");
          }
        }
        i = p;
        continue;
      }

      // Variable declaration type annotation: `const x: Type = ...`
      if (first.word === "const" || first.word === "let" || first.word === "var") {
        out.push(first.word);
        let p = first.end;
        const nameWs = skipWs(p);
        const nameW = readWord(nameWs);
        if (nameW) {
          out.push(noComments.slice(p, nameW.end));
          p = nameW.end;
          const afterNameWs = skipWs(p);
          if (noComments[afterNameWs] === ":") {
            p = skipTypeAnnotation(noComments, afterNameWs + 1, "=;");
            out.push(" ");
          }
        }
        i = p;
        continue;
      }

      // Strip `as Type` expressions
      if (first.word === "as") {
        const prevTrim = out.join("").trimEnd();
        const prevToken = prevTrim[prevTrim.length - 1] ?? "";
        if (prevToken && !/[({[,;:=?!&|+-]/.test(prevToken)) {
          const nextPos = skipTypeAnnotation(noComments, first.end, ",;)}]\n");
          i = nextPos;
          continue;
        }
      }

      out.push(first.word);
      i = first.end;
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return {
    js: out.join(""),
    exportNames: [...exportNames],
  };
}

function resolveJsonPath(root: unknown, path: string): unknown {
  const segments = path.split(".").filter(Boolean);
  let cur: unknown = root;
  for (const seg of segments) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
        return undefined;
      }
      cur = cur[idx];
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return cur;
}

function deepEqualJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function formatVal(val: unknown): string {
  if (val === undefined) return "undefined";
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function evaluateJsonFieldSpec(
  parsed: unknown,
  spec: Extract<FaultAssertionSpec, { kind: "json-field" }>,
): FaultAssertionResult {
  const start = performance.now();
  const actual = resolveJsonPath(parsed, spec.path);
  let passed = false;

  switch (spec.op) {
    case "exists":
      passed = actual !== undefined;
      break;
    case "eq":
      passed = deepEqualJson(actual, spec.expected);
      break;
    case "neq":
      passed = actual !== undefined && !deepEqualJson(actual, spec.expected);
      break;
    case "gt":
      passed =
        typeof actual === "number" &&
        typeof spec.expected === "number" &&
        actual > spec.expected;
      break;
    case "gte":
      passed =
        typeof actual === "number" &&
        typeof spec.expected === "number" &&
        actual >= spec.expected;
      break;
    case "lt":
      passed =
        typeof actual === "number" &&
        typeof spec.expected === "number" &&
        actual < spec.expected;
      break;
    case "lte":
      passed =
        typeof actual === "number" &&
        typeof spec.expected === "number" &&
        actual <= spec.expected;
      break;
    case "includes":
      passed =
        (typeof actual === "string" &&
          typeof spec.expected === "string" &&
          actual.includes(spec.expected)) ||
        (Array.isArray(actual) &&
          actual.some((item) => deepEqualJson(item, spec.expected)));
      break;
    case "matches":
      if (typeof actual === "string" && typeof spec.expected === "string") {
        try {
          passed = new RegExp(spec.expected).test(actual);
        } catch {
          passed = false;
        }
      }
      break;
  }

  const durationMs = Math.max(
    0.1,
    Number((performance.now() - start).toFixed(1)),
  );
  const message = passed
    ? `${spec.path} = ${formatVal(actual)} verified.`
    : spec.failureMessage ??
      `Expected ${spec.path} (${formatVal(actual)}) to satisfy ${spec.op} ${formatVal(spec.expected)}.`;

  return {
    id: spec.id,
    label: spec.label,
    passed,
    message,
    durationMs,
  };
}

function evaluateCodePatternSpec(
  code: string,
  runtime: FaultSandboxRuntime,
  spec: Extract<FaultAssertionSpec, { kind: "code-pattern" }>,
): FaultAssertionResult {
  const start = performance.now();
  const target = stripCodeComments(code, runtime);
  let matched = false;
  try {
    const regex = new RegExp(spec.pattern, spec.flags ?? "");
    matched = regex.test(target);
  } catch (err) {
    return {
      id: spec.id,
      label: spec.label,
      passed: false,
      message: err instanceof Error ? err.message : "Invalid assertion pattern.",
      durationMs: Math.max(0.1, Number((performance.now() - start).toFixed(1))),
    };
  }
  const passed = spec.negate ? !matched : matched;
  const durationMs = Math.max(
    0.1,
    Number((performance.now() - start).toFixed(1)),
  );
  return {
    id: spec.id,
    label: spec.label,
    passed,
    message: passed
      ? "Invariant verified against code."
      : spec.failureMessage ??
        (spec.negate
          ? "Forbidden fault pattern is still present in the code."
          : "Required implementation pattern not found yet."),
    durationMs,
  };
}

const AsyncFunctionCtor = Object.getPrototypeOf(async function () {})
  .constructor as new (...args: string[]) => (...fnArgs: unknown[]) => Promise<unknown>;

async function evaluateTsEvalSpec(
  code: string,
  spec: Extract<FaultAssertionSpec, { kind: "ts-eval" }>,
): Promise<FaultAssertionResult> {
  const start = performance.now();
  const elapsed = () =>
    Math.max(0.1, Number((performance.now() - start).toFixed(1)));

  let compiled: { js: string; exportNames: string[] };
  try {
    compiled = stripTypeScriptToJs(code);
  } catch (err) {
    return {
      id: spec.id,
      label: spec.label,
      passed: false,
      message:
        err instanceof Error
          ? `Transpile error: ${err.message}`
          : "Failed to strip TypeScript types.",
      durationMs: elapsed(),
    };
  }

  const exportObjectExpr =
    compiled.exportNames.length > 0
      ? `{ ${compiled.exportNames
          .map(
            (name) =>
              `${name}: (typeof ${name} !== "undefined" ? ${name} : undefined)`,
          )
          .join(", ")} }`
      : "{}";

  const moduleBody = `
"use strict";
${compiled.js}
return ${exportObjectExpr};
`;

  const assertFn = (condition: unknown, message?: string) => {
    if (!condition) {
      throw new Error(message || spec.failureMessage || "Assertion failed.");
    }
  };

  try {
    // Shadow browser globals so sandboxed learner code cannot touch DOM/storage/network.
    const loadModule = new AsyncFunctionCtor(
      "window",
      "document",
      "fetch",
      "localStorage",
      "sessionStorage",
      "indexedDB",
      "globalThis",
      moduleBody,
    );

    const runTest = new AsyncFunctionCtor(
      "exports",
      "assert",
      "source",
      "window",
      "document",
      "fetch",
      "localStorage",
      "sessionStorage",
      "indexedDB",
      "globalThis",
      `"use strict";\n${spec.testCode}`,
    );

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error(`Execution timed out after ${TS_EVAL_TIMEOUT_MS}ms`)),
        TS_EVAL_TIMEOUT_MS,
      );
    });

    try {
      const exportsObj = (await Promise.race([
        loadModule(
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
        ),
        timeoutPromise,
      ])) as Record<string, unknown>;

      await Promise.race([
        runTest(
          exportsObj,
          assertFn,
          code,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
        ),
        timeoutPromise,
      ]);
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }

    return {
      id: spec.id,
      label: spec.label,
      passed: true,
      message: "Behavioral test passed.",
      durationMs: elapsed(),
    };
  } catch (err) {
    return {
      id: spec.id,
      label: spec.label,
      passed: false,
      message:
        err instanceof Error
          ? err.message
          : spec.failureMessage ?? "Runtime assertion failed.",
      durationMs: elapsed(),
    };
  }
}

async function evaluateAssertionListAsync(
  runtime: FaultSandboxRuntime,
  code: string,
  specs: FaultAssertionSpec[],
  parsedJson?: unknown,
): Promise<FaultAssertionResult[]> {
  const pySpecs = specs.filter(
    (s): s is Extract<FaultAssertionSpec, { kind: "py-eval" }> =>
      s.kind === "py-eval",
  );
  const pyResultsByIndex = new Map<number, FaultAssertionResult>();
  if (pySpecs.length > 0) {
    const batchResults = await runPythonAssertions(
      code,
      pySpecs.map((s) => ({
        id: s.id,
        label: s.label,
        testCode: s.testCode,
        failureMessage: s.failureMessage,
      })),
    );
    let pyCursor = 0;
    specs.forEach((spec, idx) => {
      if (spec.kind === "py-eval") {
        const res = batchResults[pyCursor++];
        if (res) pyResultsByIndex.set(idx, res);
      }
    });
  }

  const results: FaultAssertionResult[] = [];
  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i]!;
    if (spec.kind === "py-eval") {
      results.push(
        pyResultsByIndex.get(i) ?? {
          id: spec.id,
          label: spec.label,
          passed: false,
          message: "Missing Python test result.",
        },
      );
    } else if (spec.kind === "ts-eval") {
      results.push(await evaluateTsEvalSpec(code, spec));
    } else if (spec.kind === "code-pattern") {
      results.push(evaluateCodePatternSpec(code, runtime, spec));
    } else {
      if (parsedJson !== undefined) {
        results.push(evaluateJsonFieldSpec(parsedJson, spec));
      } else {
        try {
          const parsed: unknown = JSON.parse(code);
          results.push(evaluateJsonFieldSpec(parsed, spec));
        } catch (err) {
          results.push({
            id: spec.id,
            label: spec.label,
            passed: false,
            message:
              err instanceof Error ? err.message : "Invalid JSON syntax.",
          });
        }
      }
    }
  }
  return results;
}

export function evaluateSandboxAssertions(
  runtime: FaultSandboxRuntime,
  code: string,
  brokenCode: string,
  assertions?: FaultAssertionSpec[],
): FaultAssertionResult[] | Promise<FaultAssertionResult[]> {
  const start = performance.now();
  const elapsed = () =>
    Math.max(0.1, Number((performance.now() - start).toFixed(1)));
  const trimmed = code.trim();

  // If manifest supplies real executable assertions, run them!
  if (assertions && assertions.length > 0) {
    const hasAsyncSpec = assertions.some(
      (spec) => spec.kind === "ts-eval" || spec.kind === "py-eval",
    );

    if (runtime === "json-payload") {
      let parsed: unknown;
      try {
        parsed = JSON.parse(code);
      } catch (err) {
        return [
          {
            id: "json-valid",
            label: "Payload parses as valid JSON",
            passed: false,
            message:
              err instanceof Error ? err.message : "Invalid JSON syntax.",
            durationMs: elapsed(),
          },
        ];
      }

      const validResult: FaultAssertionResult = {
        id: "json-valid",
        label: "Payload parses as valid JSON",
        passed: parsed !== null && typeof parsed === "object",
        message:
          parsed !== null && typeof parsed === "object"
            ? "JSON syntax verified."
            : "Root value must be a JSON object or array.",
        durationMs: elapsed(),
      };

      if (!hasAsyncSpec) {
        const results: FaultAssertionResult[] = [validResult];
        for (const spec of assertions) {
          if (spec.kind === "json-field") {
            results.push(evaluateJsonFieldSpec(parsed, spec));
          } else if (spec.kind === "code-pattern") {
            results.push(evaluateCodePatternSpec(code, runtime, spec));
          }
        }
        return results;
      }

      return evaluateAssertionListAsync(runtime, code, assertions, parsed).then(
        (rest) => [validResult, ...rest],
      );
    }

    const balanced = hasBalancedDelimiters(stripCodeComments(trimmed, runtime));
    if (!trimmed || !balanced) {
      return [
        {
          id: "syntax-structure",
          label: "Syntax delimiters balanced",
          passed: false,
          message:
            "Check for empty buffer or unclosed brackets, parentheses, or string literals.",
          durationMs: elapsed(),
        },
      ];
    }

    const runSyncSpec = (
      spec: Exclude<FaultAssertionSpec, { kind: "ts-eval" | "py-eval" }>,
    ): FaultAssertionResult => {
      if (spec.kind === "code-pattern") {
        return evaluateCodePatternSpec(code, runtime, spec);
      }
      try {
        const parsed: unknown = JSON.parse(code);
        return evaluateJsonFieldSpec(parsed, spec);
      } catch (err) {
        return {
          id: spec.id,
          label: spec.label,
          passed: false,
          message:
            err instanceof Error ? err.message : "Invalid JSON syntax.",
          durationMs: elapsed(),
        };
      }
    };

    if (!hasAsyncSpec) {
      return assertions.map((spec) =>
        runSyncSpec(
          spec as Exclude<FaultAssertionSpec, { kind: "ts-eval" | "py-eval" }>,
        ),
      );
    }

    return evaluateAssertionListAsync(runtime, code, assertions);
  }

  // Fallback for legacy manifests without explicit `assertions`:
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

  const balanced = hasBalancedDelimiters(stripCodeComments(trimmed, runtime));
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

/**
 * Evaluates an ExerciseSet item's visible + hidden test suites.
 * Batches all `py-eval` specs across both suites into a single Pyodide worker round-trip.
 */
export async function evaluateExerciseAssertions(
  runtime: FaultSandboxRuntime,
  code: string,
  starterCode: string,
  visibleTests: FaultAssertionSpec[],
  hiddenTests: FaultAssertionSpec[] = [],
): Promise<ExerciseRunOutcome> {
  const combined = [...visibleTests, ...hiddenTests];
  const allResults = await evaluateSandboxAssertions(
    runtime,
    code,
    starterCode,
    combined,
  );

  // If pre-flight check (invalid JSON or unbalanced delimiters) short-circuited
  // before evaluating individual specs, surface that single error under visible.
  if (allResults.length < combined.length) {
    return {
      visible: allResults,
      hidden: hiddenTests.map((t) => ({
        id: t.id,
        label: t.label,
        passed: false,
        message: "Fix syntax error above before hidden edge cases can run.",
      })),
    };
  }

  // `json-payload` prepends a synthetic `json-valid` assertion at index 0.
  const offset = runtime === "json-payload" ? 1 : 0;
  const visibleEnd = offset + visibleTests.length;
  return {
    visible: allResults.slice(0, visibleEnd),
    hidden: allResults.slice(visibleEnd),
  };
}
