import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import type { ServerResponse } from "node:http";
import { promisify } from "node:util";
import { MilestoneProjectSchema, type MilestoneProject } from "@atelier/schema";
import type { AllowlistedTestRunner } from "../runtime/persistence";
import type { BridgeResult } from "./courseBridge";

const execFileAsync = promisify(execFile);

export const MAX_TEST_OUTPUT_BYTES = 64 * 1024;
export const MAX_DIFF_BYTES = 24 * 1024;
const DEFAULT_TEST_TIMEOUT_MS = 60_000;
const MAX_TEST_TIMEOUT_MS = 120_000;

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "target",
  "dist",
  "build",
  ".next",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
]);

const FORBIDDEN_SYSTEM_ROOTS = new Set([
  "/",
  "/etc",
  "/usr",
  "/bin",
  "/sbin",
  "/system",
  "/library",
  "/var",
  "/proc",
  "/sys",
  "/dev",
  "/private/etc",
  "c:\\",
  "c:\\windows",
  "c:\\program files",
]);

export interface WorkspaceInspection {
  canonicalPath: string;
  exists: boolean;
  isGitRepo: boolean;
  gitBranch?: string;
  detectedRunners: AllowlistedTestRunner[];
  fileCount: number;
  topEntries: string[];
}

export interface WorkspaceDiffSnapshot {
  workspacePath: string;
  isGitRepo: boolean;
  branch?: string;
  changedFiles: string[];
  diffStat: string;
  diffText: string;
  truncated: boolean;
  totalBytes: number;
}

export type ProjectTestEvent =
  | {
      kind: "started";
      runner: AllowlistedTestRunner;
      commandLabel: string;
      workspacePath: string;
      timestamp: string;
    }
  | {
      kind: "output";
      stream: "stdout" | "stderr";
      chunk: string;
      timestamp: string;
    }
  | {
      kind: "completed";
      runner: AllowlistedTestRunner;
      commandLabel: string;
      passed: boolean;
      exitCode: number | null;
      output: string;
      durationMs: number;
      truncated: boolean;
      timestamp: string;
    }
  | {
      kind: "failed";
      error: string;
      timestamp: string;
    };

export function parseAllowlistedRunner(raw: unknown): AllowlistedTestRunner | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    trimmed === "pytest" ||
    trimmed === "vitest" ||
    trimmed === "cargo-test" ||
    trimmed === "go-test" ||
    trimmed === "npm-test"
  ) {
    return trimmed;
  }
  return null;
}

export function runnerDisplayName(runner: AllowlistedTestRunner): string {
  switch (runner) {
    case "pytest":
      return "pytest";
    case "vitest":
      return "vitest";
    case "cargo-test":
      return "cargo test";
    case "go-test":
      return "go test";
    case "npm-test":
      return "npm test";
  }
}

export function sanitizeTestFilter(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: "Test filter must be a string." };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 80) {
    return { ok: false, error: "Test filter must be 80 characters or fewer." };
  }
  if (trimmed.startsWith("-")) {
    return { ok: false, error: "Test filter cannot start with '-' (flag injection rejected)." };
  }
  if (trimmed.includes("..")) {
    return { ok: false, error: "Test filter cannot contain '..'." };
  }
  if (!/^[A-Za-z0-9_.:/\- ]+$/.test(trimmed)) {
    return {
      ok: false,
      error:
        "Test filter contains disallowed characters. Use letters, digits, spaces, or _ . : / - only.",
    };
  }
  return { ok: true, value: trimmed };
}

function rejectRawPathHazards(rawPath: unknown): string {
  if (typeof rawPath !== "string" || rawPath.trim().length === 0) {
    throw new Error("Workspace path cannot be empty.");
  }
  const trimmed = rawPath.trim();
  if (/[\0\r\n]/.test(trimmed)) {
    throw new Error("Workspace path contains invalid control characters.");
  }
  const segments = trimmed.split(/[\\/]+/);
  if (segments.includes("..")) {
    throw new Error("Workspace path cannot contain '..' traversal segments.");
  }
  return trimmed;
}

function isForbiddenSystemRoot(canonical: string): boolean {
  const normalized = path.resolve(canonical);
  const parent = path.dirname(normalized);
  if (parent === normalized) return true;
  return FORBIDDEN_SYSTEM_ROOTS.has(normalized.toLowerCase());
}

export async function validateWorkspaceRoot(rawPath: unknown): Promise<string> {
  const cleaned = rejectRawPathHazards(rawPath);
  let canonical: string;
  try {
    canonical = await fs.realpath(cleaned);
  } catch {
    throw new Error(`Workspace directory does not exist: ${cleaned}`);
  }
  const stat = await fs.stat(canonical);
  if (!stat.isDirectory()) {
    throw new Error("Workspace path must point to a directory, not a file.");
  }
  if (isForbiddenSystemRoot(canonical)) {
    throw new Error("Refusing to bind a system root directory as a project workspace.");
  }
  return canonical;
}

export async function validateScaffoldTargetDir(rawPath: unknown): Promise<string> {
  const cleaned = rejectRawPathHazards(rawPath);
  try {
    await fs.access(cleaned);
    return await validateWorkspaceRoot(cleaned);
  } catch {
    // Create one child directory under an existing, validated parent.
  }
  const resolved = path.resolve(cleaned);
  const parent = path.dirname(resolved);
  const child = path.basename(resolved);
  if (!child || child === "." || child === "..") {
    throw new Error("Invalid scaffold folder name.");
  }
  const canonicalParent = await validateWorkspaceRoot(parent);
  const target = path.join(canonicalParent, child);
  await fs.mkdir(target);
  return await validateWorkspaceRoot(target);
}

export async function resolveConfinedChildFile(
  canonicalRoot: string,
  relativePath: string,
): Promise<string> {
  if (
    !relativePath ||
    relativePath.includes("\0") ||
    relativePath.includes("\\") ||
    relativePath.startsWith("/")
  ) {
    throw new Error(`Unsafe relative path: ${relativePath}`);
  }
  const parts = relativePath.split("/");
  if (parts.some((p) => !p || p === "." || p === "..")) {
    throw new Error(`Relative path escapes confined workspace: ${relativePath}`);
  }

  let cursor = canonicalRoot;
  for (let i = 0; i < parts.length - 1; i += 1) {
    cursor = path.join(cursor, parts[i]!);
    try {
      const lstat = await fs.lstat(cursor);
      if (lstat.isSymbolicLink()) {
        throw new Error("Symlink directory inside workspace is not allowed for scaffolding.");
      }
      const real = await fs.realpath(cursor);
      if (real !== canonicalRoot && !real.startsWith(`${canonicalRoot}${path.sep}`)) {
        throw new Error("Target directory escapes confined workspace.");
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
        throw err;
      }
    }
  }

  const target = path.join(canonicalRoot, ...parts);
  try {
    const lstat = await fs.lstat(target);
    if (lstat.isSymbolicLink()) {
      throw new Error("Refusing to write through a symlink inside the workspace.");
    }
    const real = await fs.realpath(target);
    if (!real.startsWith(`${canonicalRoot}${path.sep}`)) {
      throw new Error("Target file escapes confined workspace.");
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw err;
    }
  }

  return target;
}

async function fileExists(p: string): Promise<boolean> {
  try {
    const stat = await fs.stat(p);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function detectRunnersInDir(root: string): Promise<AllowlistedTestRunner[]> {
  const found: AllowlistedTestRunner[] = [];
  const add = (r: AllowlistedTestRunner) => {
    if (!found.includes(r)) found.push(r);
  };

  const pkgPath = path.join(root, "package.json");
  if (await fileExists(pkgPath)) {
    const raw = await fs.readFile(pkgPath, "utf8").catch(() => "");
    if (raw.includes('"vitest"')) add("vitest");
    if (raw.includes('"test"')) add("npm-test");
  }
  if (
    (await fileExists(path.join(root, "vitest.config.ts"))) ||
    (await fileExists(path.join(root, "vitest.config.js"))) ||
    (await fileExists(path.join(root, "vitest.config.mts")))
  ) {
    add("vitest");
  }
  if (
    (await fileExists(path.join(root, "pytest.ini"))) ||
    (await fileExists(path.join(root, "pyproject.toml"))) ||
    (await fileExists(path.join(root, "requirements.txt"))) ||
    (await fileExists(path.join(root, "setup.py")))
  ) {
    add("pytest");
  } else {
    const entries = await fs.readdir(root).catch(() => []);
    if (entries.some((name) => name.endsWith(".py"))) add("pytest");
  }
  if (await fileExists(path.join(root, "Cargo.toml"))) add("cargo-test");
  if (await fileExists(path.join(root, "go.mod"))) add("go-test");

  return found;
}

async function probeGitInfo(
  canonicalRoot: string,
): Promise<{ isGitRepo: boolean; gitBranch?: string }> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-C", canonicalRoot, "rev-parse", "--is-inside-work-tree"],
      { timeout: 5000 },
    );
    if (stdout.trim() !== "true") return { isGitRepo: false };
    const branchOut = await execFileAsync(
      "git",
      ["-C", canonicalRoot, "rev-parse", "--abbrev-ref", "HEAD"],
      { timeout: 5000 },
    ).catch(() => ({ stdout: "" }));
    const branch = branchOut.stdout.trim();
    return { isGitRepo: true, gitBranch: branch || undefined };
  } catch {
    return { isGitRepo: false };
  }
}

async function countFilesConfined(
  dir: string,
  canonicalRoot: string,
  depth: number,
  counter: { count: number },
): Promise<void> {
  if (depth > 4 || counter.count >= 500) return;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    const real = await fs.realpath(full).catch(() => null);
    if (!real || !real.startsWith(`${canonicalRoot}${path.sep}`)) continue;
    if (entry.isFile()) {
      counter.count += 1;
    } else if (entry.isDirectory()) {
      await countFilesConfined(real, canonicalRoot, depth + 1, counter);
    }
  }
}

export async function handleInspectProjectWorkspace(raw: unknown): Promise<BridgeResult> {
  if (!raw || typeof raw !== "object") {
    return { status: 400, body: { error: "invalid-inspect-request" } };
  }
  const { localPath } = raw as { localPath?: unknown };
  try {
    const canonicalPath = await validateWorkspaceRoot(localPath);
    const [{ isGitRepo, gitBranch }, detectedRunners] = await Promise.all([
      probeGitInfo(canonicalPath),
      detectRunnersInDir(canonicalPath),
    ]);
    const counter = { count: 0 };
    await countFilesConfined(canonicalPath, canonicalPath, 0, counter);
    const topEntries = (await fs.readdir(canonicalPath).catch(() => []))
      .filter((name) => !IGNORED_DIRS.has(name))
      .sort()
      .slice(0, 16);

    const inspection: WorkspaceInspection = {
      canonicalPath,
      exists: true,
      isGitRepo,
      gitBranch,
      detectedRunners,
      fileCount: counter.count,
      topEntries,
    };
    return { status: 200, body: { inspection } };
  } catch (err) {
    return {
      status: 400,
      body: { error: err instanceof Error ? err.message : String(err) },
    };
  }
}

function buildStarterFiles(
  project: MilestoneProject,
  template: AllowlistedTestRunner,
): Array<[string, string]> {
  const readmeLines = [
    `# ${project.title}`,
    "",
    project.brief,
    "",
    `- **Estimated effort:** ${project.estimatedMinutes} minutes`,
    `- **Test runner:** \`${runnerDisplayName(template)}\``,
    "",
    "## Milestones",
    "",
  ];
  const trackerLines = [`# ${project.title} — Milestone Tracker`, ""];

  project.milestones.forEach((m, index) => {
    readmeLines.push(`### ${index + 1}. ${m.title} (\`${m.id}\`)`, "", m.brief, "");
    trackerLines.push(`## M${index + 1} · ${m.title}`, "");
    if (m.acceptanceChecks.length > 0) {
      readmeLines.push("**Done when:**");
      for (const check of m.acceptanceChecks) {
        readmeLines.push(`- [ ] ${check}`);
        trackerLines.push(`- [ ] ${check}`);
      }
      readmeLines.push("");
      trackerLines.push("");
    }
    if (m.rubric.length > 0) {
      readmeLines.push("**Reviewed for:**");
      for (const point of m.rubric) {
        readmeLines.push(`- ${point}`);
      }
      readmeLines.push("");
    }
  });

  const files: Array<[string, string]> = [
    ["README.md", `${readmeLines.join("\n")}\n`],
    ["MILESTONES.md", `${trackerLines.join("\n")}\n`],
    [
      ".gitignore",
      "node_modules/\ntarget/\ndist/\n__pycache__/\n.pytest_cache/\n.venv/\n",
    ],
  ];

  const firstTitle = project.milestones[0]?.title ?? "Milestone 1";
  const safeIdent = project.id.replace(/[^a-zA-Z0-9]/g, "_");

  if (template === "pytest") {
    files.push([
      "solution.py",
      `"""Starter module for ${project.title}."""\n\n\ndef milestone_ready() -> bool:\n    # Implement Milestone 1: ${firstTitle}\n    return False\n`,
    ]);
    files.push([
      "tests/test_milestones.py",
      `from solution import milestone_ready\n\n\ndef test_milestone_one():\n    """${firstTitle}"""\n    assert milestone_ready() is True\n`,
    ]);
  } else if (template === "vitest") {
    files.push([
      "package.json",
      `${JSON.stringify(
        {
          name: project.id,
          private: true,
          type: "module",
          scripts: { test: "vitest run" },
          devDependencies: { vitest: "^3.0.0" },
        },
        null,
        2,
      )}\n`,
    ]);
    files.push([
      "src/solution.ts",
      `// Starter implementation for ${project.title}\nexport function milestoneReady(): boolean {\n  // Implement Milestone 1: ${firstTitle}\n  return false;\n}\n`,
    ]);
    files.push([
      "tests/milestones.test.ts",
      `import { describe, expect, it } from "vitest";\nimport { milestoneReady } from "../src/solution";\n\ndescribe(${JSON.stringify(project.title)}, () => {\n  it(${JSON.stringify(`completes ${firstTitle}`)}, () => {\n    expect(milestoneReady()).toBe(true);\n  });\n});\n`,
    ]);
  } else if (template === "npm-test") {
    files.push([
      "package.json",
      `${JSON.stringify(
        {
          name: project.id,
          private: true,
          type: "module",
          scripts: { test: "node --test" },
        },
        null,
        2,
      )}\n`,
    ]);
    files.push([
      "src/solution.mjs",
      `// Starter implementation for ${project.title}\nexport function milestoneReady() {\n  // Implement Milestone 1: ${firstTitle}\n  return false;\n}\n`,
    ]);
    files.push([
      "test/milestones.test.mjs",
      `import test from "node:test";\nimport assert from "node:assert/strict";\nimport { milestoneReady } from "../src/solution.mjs";\n\ntest(${JSON.stringify(firstTitle)}, () => {\n  assert.equal(milestoneReady(), true);\n});\n`,
    ]);
  } else if (template === "cargo-test") {
    files.push([
      "Cargo.toml",
      `[package]\nname = "${safeIdent}"\nversion = "0.1.0"\nedition = "2021"\n`,
    ]);
    files.push([
      "src/lib.rs",
      `// Starter implementation for ${project.title}\npub fn milestone_ready() -> bool {\n    // Implement Milestone 1: ${firstTitle}\n    false\n}\n\n#[cfg(test)]\nmod tests {\n    use super::*;\n\n    #[test]\n    fn milestone_one() {\n        assert!(milestone_ready());\n    }\n}\n`,
    ]);
  } else if (template === "go-test") {
    files.push(["go.mod", `module atelier/${project.id}\n\ngo 1.22\n`]);
    files.push([
      "solution.go",
      `package solution\n\n// MilestoneReady implements Milestone 1: ${firstTitle}\nfunc MilestoneReady() bool {\n\treturn false\n}\n`,
    ]);
    files.push([
      "solution_test.go",
      `package solution\n\nimport "testing"\n\nfunc TestMilestoneOne(t *testing.T) {\n\tif !MilestoneReady() {\n\t\tt.Fatalf("expected Milestone 1 to pass")\n\t}\n}\n`,
    ]);
  }

  return files;
}

export async function handleScaffoldProjectWorkspace(raw: unknown): Promise<BridgeResult> {
  if (!raw || typeof raw !== "object") {
    return { status: 400, body: { error: "invalid-scaffold-request" } };
  }
  const input = raw as {
    localPath?: unknown;
    project?: unknown;
    template?: unknown;
    overwrite?: unknown;
  };
  const template = parseAllowlistedRunner(input.template);
  if (!template) {
    return {
      status: 400,
      body: {
        error:
          "Invalid starter template. Allowed: pytest, vitest, cargo-test, go-test, npm-test.",
      },
    };
  }
  const parsedProject = MilestoneProjectSchema.safeParse(input.project);
  if (!parsedProject.success) {
    return {
      status: 400,
      body: { error: "Invalid project payload for scaffolding." },
    };
  }

  try {
    const canonicalRoot = await validateScaffoldTargetDir(input.localPath);
    const files = buildStarterFiles(parsedProject.data, template);
    const createdFiles: string[] = [];
    const skippedFiles: string[] = [];
    const overwrite = input.overwrite === true;

    for (const [relPath, content] of files) {
      const target = await resolveConfinedChildFile(canonicalRoot, relPath);
      if (!overwrite && (await fileExists(target))) {
        skippedFiles.push(relPath);
        continue;
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content, "utf8");
      createdFiles.push(relPath);
    }

    return {
      status: 200,
      body: {
        workspacePath: canonicalRoot,
        createdFiles,
        skippedFiles,
      },
    };
  } catch (err) {
    return {
      status: 400,
      body: { error: err instanceof Error ? err.message : String(err) },
    };
  }
}

export async function buildAllowlistedCommandSpec(
  canonicalRoot: string,
  runner: AllowlistedTestRunner,
  rawFilter: unknown,
): Promise<{ program: string; args: string[]; commandLabel: string }> {
  const filterRes = sanitizeTestFilter(rawFilter);
  if (!filterRes.ok) {
    throw new Error(filterRes.error);
  }
  const filter = filterRes.value;
  let program: string;
  let args: string[];

  if (runner === "pytest") {
    program = "pytest";
    args = filter ? ["-q", "-k", filter] : ["-q"];
  } else if (runner === "vitest") {
    const binName = process.platform === "win32" ? "vitest.cmd" : "vitest";
    const localBin = path.join(canonicalRoot, "node_modules", ".bin", binName);
    const resolvedBin = await fs.realpath(localBin).catch(() => null);
    if (
      resolvedBin &&
      resolvedBin.startsWith(`${canonicalRoot}${path.sep}`) &&
      (await fileExists(resolvedBin))
    ) {
      program = resolvedBin;
      args = filter ? ["run", "-t", filter] : ["run"];
    } else {
      program = "npx";
      args = filter
        ? ["--no-install", "vitest", "run", "-t", filter]
        : ["--no-install", "vitest", "run"];
    }
  } else if (runner === "cargo-test") {
    program = "cargo";
    args = filter ? ["test", filter] : ["test"];
  } else if (runner === "go-test") {
    program = "go";
    args = filter ? ["test", "./...", "-run", filter] : ["test", "./..."];
  } else {
    program = "npm";
    args = ["test"];
  }

  const commandLabel =
    filter && runner !== "npm-test"
      ? `${runnerDisplayName(runner)} (${filter})`
      : runnerDisplayName(runner);

  return { program, args, commandLabel };
}

export async function executeAllowlistedProjectTests(
  raw: unknown,
  onEvent: (event: ProjectTestEvent) => void,
): Promise<{
  status: number;
  error?: string;
  result?: {
    runner: AllowlistedTestRunner;
    commandLabel: string;
    passed: boolean;
    exitCode: number | null;
    output: string;
    durationMs: number;
    truncated: boolean;
    ranAt: string;
  };
}> {
  if (!raw || typeof raw !== "object") {
    return { status: 400, error: "Invalid test run request." };
  }
  const input = raw as {
    localPath?: unknown;
    runner?: unknown;
    testFilter?: unknown;
    timeoutSecs?: unknown;
  };
  const runner = parseAllowlistedRunner(input.runner);
  if (!runner) {
    return {
      status: 400,
      error: `Command "${String(input.runner ?? "")}" is not in the allowlist. Allowed runners: pytest, vitest, cargo-test, go-test, npm-test.`,
    };
  }

  let canonicalRoot: string;
  let spec: { program: string; args: string[]; commandLabel: string };
  try {
    canonicalRoot = await validateWorkspaceRoot(input.localPath);
    spec = await buildAllowlistedCommandSpec(canonicalRoot, runner, input.testFilter);
  } catch (err) {
    return { status: 400, error: err instanceof Error ? err.message : String(err) };
  }

  const timeoutMs =
    typeof input.timeoutSecs === "number" && Number.isFinite(input.timeoutSecs)
      ? Math.max(1000, Math.min(MAX_TEST_TIMEOUT_MS, Math.round(input.timeoutSecs * 1000)))
      : DEFAULT_TEST_TIMEOUT_MS;

  onEvent({
    kind: "started",
    runner,
    commandLabel: spec.commandLabel,
    workspacePath: canonicalRoot,
    timestamp: new Date().toISOString(),
  });

  const startedAt = Date.now();
  return new Promise((resolve) => {
    const child = spawn(spec.program, spec.args, {
      cwd: canonicalRoot,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let output = "";
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const append = (stream: "stdout" | "stderr", chunkBuf: Buffer) => {
      const chunk = chunkBuf.toString("utf8");
      if (output.length < MAX_TEST_OUTPUT_BYTES) {
        const remaining = MAX_TEST_OUTPUT_BYTES - output.length;
        if (chunk.length <= remaining) {
          output += chunk;
        } else {
          output += chunk.slice(0, remaining);
          truncated = true;
        }
      } else {
        truncated = true;
      }
      onEvent({
        kind: "output",
        stream,
        chunk,
        timestamp: new Date().toISOString(),
      });
    };

    child.stdout?.on("data", (buf: Buffer) => append("stdout", buf));
    child.stderr?.on("data", (buf: Buffer) => append("stderr", buf));

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const message = `Failed to launch \`${spec.program}\` in workspace: ${err.message}`;
      onEvent({ kind: "failed", error: message, timestamp: new Date().toISOString() });
      resolve({ status: 500, error: message });
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (timedOut) {
        const notice = `\n[atelier] Test run timed out after ${Math.round(timeoutMs / 1000)}s and was terminated.\n`;
        output += notice;
        onEvent({
          kind: "output",
          stream: "stderr",
          chunk: notice,
          timestamp: new Date().toISOString(),
        });
      }
      const exitCode = timedOut ? null : code;
      const passed = !timedOut && exitCode === 0;
      const durationMs = Date.now() - startedAt;
      const ranAt = new Date().toISOString();
      onEvent({
        kind: "completed",
        runner,
        commandLabel: spec.commandLabel,
        passed,
        exitCode,
        output,
        durationMs,
        truncated,
        timestamp: ranAt,
      });
      resolve({
        status: 200,
        result: {
          runner,
          commandLabel: spec.commandLabel,
          passed,
          exitCode,
          output,
          durationMs,
          truncated,
          ranAt,
        },
      });
    });
  });
}

export async function handleRunProjectTestsSse(
  raw: unknown,
  res: ServerResponse,
): Promise<void> {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  const writeFrame = (event: ProjectTestEvent) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };
  const outcome = await executeAllowlistedProjectTests(raw, writeFrame);
  if (outcome.error && outcome.status === 400) {
    writeFrame({
      kind: "failed",
      error: outcome.error,
      timestamp: new Date().toISOString(),
    });
  }
  if (!res.writableEnded) {
    res.end();
  }
}

function appendDiffCapped(
  state: { text: string; truncated: boolean },
  addition: string,
): void {
  if (state.text.length >= MAX_DIFF_BYTES) {
    state.truncated = true;
    return;
  }
  const remaining = MAX_DIFF_BYTES - state.text.length;
  if (addition.length <= remaining) {
    state.text += addition;
  } else {
    state.text += addition.slice(0, remaining);
    state.text += "\n... [diff truncated at 24 KB read-only safety cap]\n";
    state.truncated = true;
  }
}

async function readConfinedText(
  canonicalRoot: string,
  candidate: string,
): Promise<string | null> {
  try {
    const lstat = await fs.lstat(candidate);
    if (lstat.isSymbolicLink() || !lstat.isFile() || lstat.size > 128 * 1024) {
      return null;
    }
    const real = await fs.realpath(candidate);
    if (!real.startsWith(`${canonicalRoot}${path.sep}`)) return null;
    const buf = await fs.readFile(real);
    const sample = buf.subarray(0, Math.min(buf.length, 2048));
    if (sample.includes(0)) return null;
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

async function collectNonGitFiles(
  dir: string,
  canonicalRoot: string,
  depth: number,
  out: string[],
): Promise<void> {
  if (depth > 4 || out.length >= 12) return;
  const entries = (await fs.readdir(dir, { withFileTypes: true }).catch(() => []))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (out.length >= 12) break;
    if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name) || entry.isSymbolicLink()) {
      continue;
    }
    const full = path.join(dir, entry.name);
    const real = await fs.realpath(full).catch(() => null);
    if (!real || !real.startsWith(`${canonicalRoot}${path.sep}`)) continue;
    if (entry.isFile()) {
      out.push(real);
    } else if (entry.isDirectory()) {
      await collectNonGitFiles(real, canonicalRoot, depth + 1, out);
    }
  }
}

export async function handleCollectWorkspaceDiff(raw: unknown): Promise<BridgeResult> {
  if (!raw || typeof raw !== "object") {
    return { status: 400, body: { error: "invalid-diff-request" } };
  }
  const { localPath } = raw as { localPath?: unknown };
  try {
    const canonicalRoot = await validateWorkspaceRoot(localPath);
    const { isGitRepo, gitBranch } = await probeGitInfo(canonicalRoot);
    const changedFiles: string[] = [];
    const seen = new Set<string>();
    const diffState = { text: "", truncated: false };

    if (isGitRepo) {
      const statusOut = await execFileAsync(
        "git",
        ["-C", canonicalRoot, "status", "--porcelain", "--untracked-files=normal"],
        { timeout: 10_000, maxBuffer: 512 * 1024 },
      ).catch(() => ({ stdout: "" }));

      const untracked: string[] = [];
      for (const line of statusOut.stdout.split(/\r?\n/)) {
        if (line.length < 4) continue;
        const code = line.slice(0, 2);
        const rawFile = line.slice(3).trim().replace(/^"|"$/g, "");
        const rel = rawFile.split(" -> ").pop() ?? rawFile;
        if (!seen.has(rel)) {
          seen.add(rel);
          changedFiles.push(rel);
        }
        if (code === "??") untracked.push(rel);
      }

      let rawDiff = "";
      try {
        const res = await execFileAsync(
          "git",
          ["-C", canonicalRoot, "diff", "HEAD", "--no-color", "--unified=3"],
          { timeout: 10_000, maxBuffer: 1024 * 1024 },
        );
        rawDiff = res.stdout;
      } catch {
        const fallback = await execFileAsync(
          "git",
          ["-C", canonicalRoot, "diff", "--no-color", "--unified=3"],
          { timeout: 10_000, maxBuffer: 1024 * 1024 },
        ).catch(() => ({ stdout: "" }));
        rawDiff = fallback.stdout;
      }

      if (rawDiff.trim().length > 0) {
        appendDiffCapped(diffState, rawDiff);
      }

      for (const rel of untracked.slice(0, 8)) {
        const content = await readConfinedText(canonicalRoot, path.join(canonicalRoot, rel));
        if (content !== null) {
          appendDiffCapped(diffState, `\n--- /dev/null\n+++ b/${rel} (untracked)\n`);
          appendDiffCapped(diffState, content.endsWith("\n") ? content : `${content}\n`);
        }
      }

      const diffStat =
        changedFiles.length === 0
          ? "Clean working tree (no uncommitted diff)"
          : `${changedFiles.length} changed file${changedFiles.length === 1 ? "" : "s"}`;

      const snapshot: WorkspaceDiffSnapshot = {
        workspacePath: canonicalRoot,
        isGitRepo: true,
        branch: gitBranch,
        changedFiles,
        diffStat,
        diffText: diffState.text,
        truncated: diffState.truncated,
        totalBytes: Buffer.byteLength(diffState.text, "utf8"),
      };
      return { status: 200, body: { diff: snapshot } };
    }

    const files: string[] = [];
    await collectNonGitFiles(canonicalRoot, canonicalRoot, 0, files);
    for (const file of files) {
      const rel = path.relative(canonicalRoot, file);
      changedFiles.push(rel);
      const content = await readConfinedText(canonicalRoot, file);
      if (content !== null) {
        appendDiffCapped(diffState, `\n=== ${rel} ===\n`);
        appendDiffCapped(diffState, content.endsWith("\n") ? content : `${content}\n`);
      }
    }

    const diffStat =
      changedFiles.length === 0
        ? "Empty folder (no source files found)"
        : `${changedFiles.length} local source file${changedFiles.length === 1 ? "" : "s"} (non-git snapshot)`;

    const snapshot: WorkspaceDiffSnapshot = {
      workspacePath: canonicalRoot,
      isGitRepo: false,
      changedFiles,
      diffStat,
      diffText: diffState.text,
      truncated: diffState.truncated,
      totalBytes: Buffer.byteLength(diffState.text, "utf8"),
    };
    return { status: 200, body: { diff: snapshot } };
  } catch (err) {
    return {
      status: 400,
      body: { error: err instanceof Error ? err.message : String(err) },
    };
  }
}
