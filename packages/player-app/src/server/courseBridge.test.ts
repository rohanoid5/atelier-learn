import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EMPTY_DRAFT, buildCourseRequest, withTopic } from "../intake/request";
import {
  handleCheckCourseFreshness,
  handleDeleteCourse,
  handleDuplicateCourse,
  handleProbeMcpServer,
  handleReadBook,
  handleRemoveMcpServer,
  handleSaveBook,
  handleSaveMcpServer,
  handleSaveRequest,
  handleUploadLocalSource,
  listCourses,
  listMcpServers,
} from "./courseBridge";
import {
  MAX_DIFF_BYTES,
  executeAllowlistedProjectTests,
  handleCollectWorkspaceDiff,
  handleInspectProjectWorkspace,
  handleScaffoldProjectWorkspace,
  resolveConfinedChildFile,
  sanitizeTestFilter,
  type ProjectTestEvent,
} from "./projectWorkspaceBridge";

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "atelier-bridge-"));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const validRequest = () => buildCourseRequest(withTopic(EMPTY_DRAFT, "Raft Consensus"));

describe("courseBridge", () => {
  it("writes courses/<slug>/request.json and returns the compile command", async () => {
    const res = await handleSaveRequest(validRequest(), root);
    expect(res.status).toBe(201);
    expect(res.body.compileCommand).toBe(
      "@curriculum-compiler Compile courses/raft-consensus/request.json",
    );
    const written = JSON.parse(await fs.readFile(path.join(root, "raft-consensus", "request.json"), "utf8"));
    expect(written.preferredStudio).toBe("editorial");

    const [summary] = await listCourses(root);
    expect(summary).toMatchObject({ slug: "raft-consensus", hasRequest: true, hasManifest: false, topic: "Raft Consensus" });
    expect(summary?.request).toEqual(validRequest());
  });

  it("lists a draft with an invalid request without offering it for editing", async () => {
    await fs.mkdir(path.join(root, "broken"));
    await fs.writeFile(path.join(root, "broken", "request.json"), JSON.stringify({ topic: "Broken" }));
    const [summary] = await listCourses(root);
    expect(summary).toMatchObject({ slug: "broken", topic: "Broken" });
    expect(summary?.request).toBeUndefined();
  });

  it("returns 409 for an existing request unless overwrite is set", async () => {
    await handleSaveRequest(validRequest(), root);
    const updated = { ...validRequest(), preferredStudio: "instrument" as const };

    expect((await handleSaveRequest(updated, root)).status).toBe(409);
    expect((await handleSaveRequest(updated, root, { overwrite: true })).status).toBe(201);
    const written = JSON.parse(await fs.readFile(path.join(root, "raft-consensus", "request.json"), "utf8"));
    expect(written.preferredStudio).toBe("instrument");
  });

  it("rejects invalid payloads and traversal slugs without touching disk", async () => {
    const bad = await handleSaveRequest({ ...validRequest(), slug: "../escape" }, root);
    expect(bad.status).toBe(400);
    const skewed = await handleSaveRequest({ ...validRequest(), modeWeights: { explorable: 10 } }, root);
    expect(skewed.status).toBe(400);
    expect(await fs.readdir(root)).toEqual([]);
    await expect(fs.access(path.join(root, "..", "escape"))).rejects.toThrow();
  });

  it("lists nothing when the courses folder is missing", async () => {
    expect(await listCourses(path.join(root, "missing"))).toEqual([]);
  });

  it("manages and probes .mcp.json servers safely (missing env, missing path, valid binary)", async () => {
    const saved = await handleSaveMcpServer(
      {
        id: "github-ro",
        command: "node",
        args: ["-v"],
        env: { GITHUB_PERSONAL_ACCESS_TOKEN: "${ATELIER_UNSET_TEST_TOKEN}" },
      },
      root,
    );
    expect(saved.status).toBe(200);

    const servers = await listMcpServers(root);
    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({
      id: "github-ro",
      transport: "stdio",
      policy: "read-only",
      missingEnvVars: ["ATELIER_UNSET_TEST_TOKEN"],
    });

    const probeMissingEnv = await handleProbeMcpServer("github-ro", root);
    expect(probeMissingEnv.status).toBe(200);
    expect((probeMissingEnv.body.probe as { status: string }).status).toBe(
      "missing-env",
    );

    await handleSaveMcpServer(
      {
        id: "local-docs",
        command: "node",
        args: ["./does-not-exist"],
      },
      root,
    );
    const probeMissingPath = await handleProbeMcpServer("local-docs", root);
    expect((probeMissingPath.body.probe as { status: string }).status).toBe(
      "missing-path",
    );

    const removed = await handleRemoveMcpServer("github-ro", root);
    expect(removed.status).toBe(200);
    expect(removed.body.removed).toBe(true);
    expect((await listMcpServers(root)).map((s) => s.id)).toEqual(["local-docs"]);
  });

  it("uploads local source files, detects local file freshness drift, duplicates, and deletes courses", async () => {
    const coursesDir = path.join(root, "courses");
    await fs.mkdir(coursesDir, { recursive: true });

    // Upload an RFC markdown file into ./local-sources/
    const upload = await handleUploadLocalSource(
      { filename: "rfc-rate-limit.md", content: "# RFC 402\nUse atomic Lua.\n" },
      root,
    );
    expect(upload.status).toBe(201);
    expect(upload.body.relativePath).toBe("./local-sources/rfc-rate-limit.md");

    // Freshness check detects the newly written file relative to an older compiledAt timestamp
    const freshness = await handleCheckCourseFreshness(
      {
        compiledAt: "2020-01-01T00:00:00Z",
        localPaths: ["./local-sources/rfc-rate-limit.md"],
      },
      root,
    );
    expect(freshness.status).toBe(200);
    const updates = freshness.body.localFileUpdates as Array<{ path: string }>;
    expect(updates).toHaveLength(1);
    expect(updates[0]?.path).toContain("rfc-rate-limit.md");

    // Save -> Duplicate -> Delete lifecycle
    await handleSaveRequest(validRequest(), coursesDir);
    const dup = await handleDuplicateCourse(
      { sourceSlug: "raft-consensus", targetSlug: "raft-consensus-copy" },
      coursesDir,
    );
    expect(dup.status).toBe(201);
    expect(dup.body.slug).toBe("raft-consensus-copy");

    const del = await handleDeleteCourse("raft-consensus-copy", coursesDir);
    expect(del.status).toBe(200);
    expect(del.body.deleted).toBe(true);
    expect((await listCourses(coursesDir)).map((c) => c.slug)).toEqual([
      "raft-consensus",
    ]);
  });

  it("saves books with statuses derived from disk, and refuses to shadow a sprint", async () => {
    const fixtures = path.resolve(__dirname, "../../../schema/fixtures");
    const slug = "retrieval-foundations";
    const book = JSON.parse(
      await fs.readFile(path.join(fixtures, slug, "book.json"), "utf8"),
    );

    // Nothing is compiled in this root, so a claimed "ready" chapter becomes planned.
    const saved = await handleSaveBook(book, root);
    expect(saved.status).toBe(200);
    expect(saved.body.book).toMatchObject({ chapters: [{ status: "planned" }, {}, {}] });

    await fs.cp(path.join(fixtures, slug, "chapters"), path.join(root, slug, "chapters"), {
      recursive: true,
    });
    const read = await handleReadBook(slug, root);
    expect(read.body.book).toMatchObject({
      chapters: [{ status: "ready" }, { status: "planned" }, { status: "planned" }],
    });
    expect((await listCourses(root))[0]).toMatchObject({ slug, hasBook: true, hasManifest: false });

    expect((await handleReadBook("not-a-book", root)).body).toEqual({ book: null });
    const reordered = { ...book, chapters: [...book.chapters].reverse() };
    expect((await handleSaveBook(reordered, root)).status).toBe(400);

    await fs.writeFile(path.join(root, slug, "manifest.json"), "{}");
    expect((await handleSaveBook(book, root)).status).toBe(409);
  });

  it("enforces local workspace path confinement, command allowlist, and injection guards", async () => {
    expect((await handleInspectProjectWorkspace({ localPath: "" })).status).toBe(400);
    expect((await handleInspectProjectWorkspace({ localPath: "/" })).status).toBe(400);
    expect((await handleInspectProjectWorkspace({ localPath: "/etc" })).status).toBe(400);
    expect((await handleInspectProjectWorkspace({ localPath: `${root}/../etc` })).status).toBe(400);
    expect((await handleInspectProjectWorkspace({ localPath: `${root}\0bad` })).status).toBe(400);

    // Reject symlink escape on child file resolution
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "atelier-outside-"));
    try {
      const canonicalRoot = await fs.realpath(root);
      await fs.symlink(outside, path.join(canonicalRoot, "escape-link"));
      await expect(
        resolveConfinedChildFile(canonicalRoot, "escape-link/pwn.txt"),
      ).rejects.toThrow(/symlink/i);
      await expect(
        resolveConfinedChildFile(canonicalRoot, "../outside.txt"),
      ).rejects.toThrow(/escapes/i);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }

    // Reject arbitrary commands & shell injection
    for (const badRunner of [
      "sh",
      "bash -c whoami",
      "pytest; rm -rf /",
      "npm test && id",
      "vitest | cat",
      "cargo-test $(id)",
    ]) {
      const res = await executeAllowlistedProjectTests(
        { localPath: root, runner: badRunner },
        () => undefined,
      );
      expect(res.status).toBe(400);
      expect(res.error).toMatch(/allowlist/i);
    }

    // Reject flag injection & shell metacharacters in testFilter
    for (const badFilter of [
      "--eval=process.exit(1)",
      "-c",
      "foo; rm -rf /",
      "foo && whoami",
      "`id`",
      "$(whoami)",
      "../secret",
    ]) {
      const check = sanitizeTestFilter(badFilter);
      expect(check.ok).toBe(false);
    }
    expect(sanitizeTestFilter("milestone_one")).toEqual({
      ok: true,
      value: "milestone_one",
    });
  });

  it("scaffolds starter files, executes confined allowlisted npm-test, and collects capped read-only git diff", { timeout: 20_000 }, async () => {
    const project = {
      id: "proj-01-eval",
      title: "Retrieval Eval Harness",
      unlocksAfterChapterId: "ch-01-lexical",
      estimatedMinutes: 90,
      brief: "Measure recall@k and MRR.",
      supportsLocalWorkspace: true,
      milestones: [
        {
          id: "labeled-queries",
          title: "Label 20 Queries",
          brief: "Collect queries.",
          acceptanceChecks: ["At least 20 labeled queries"],
          rubric: ["Handles zero-hit queries"],
        },
      ],
    };

    const targetDir = path.join(root, "eval-harness");
    const scaffolded = await handleScaffoldProjectWorkspace({
      localPath: targetDir,
      project,
      template: "npm-test",
      overwrite: false,
    });
    expect(scaffolded.status).toBe(200);
    expect(scaffolded.body.createdFiles).toContain("README.md");
    expect(scaffolded.body.createdFiles).toContain("src/solution.mjs");

    // Re-scaffolding preserves learner edits
    await fs.writeFile(
      path.join(targetDir, "src/solution.mjs"),
      "export function milestoneReady() { return true; }\n",
      "utf8",
    );
    const second = await handleScaffoldProjectWorkspace({
      localPath: targetDir,
      project,
      template: "npm-test",
      overwrite: false,
    });
    expect(second.body.skippedFiles).toContain("src/solution.mjs");

    const inspected = await handleInspectProjectWorkspace({ localPath: targetDir });
    expect(inspected.status).toBe(200);
    expect((inspected.body.inspection as { detectedRunners: string[] }).detectedRunners).toContain(
      "npm-test",
    );

    // Run allowlisted npm-test confined to targetDir (starter test passes now that milestoneReady returns true)
    const events: ProjectTestEvent[] = [];
    const run = await executeAllowlistedProjectTests(
      { localPath: targetDir, runner: "npm-test", timeoutSecs: 20 },
      (ev) => events.push(ev),
    );
    expect(run.status).toBe(200);
    expect(run.result?.passed).toBe(true);
    expect(events.some((e) => e.kind === "started")).toBe(true);
    expect(events.some((e) => e.kind === "completed" && e.passed)).toBe(true);

    // Initialize git repo, commit, modify + add oversized untracked file, verify read-only capped diff
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: "Atelier Test",
      GIT_AUTHOR_EMAIL: "test@atelier.local",
      GIT_COMMITTER_NAME: "Atelier Test",
      GIT_COMMITTER_EMAIL: "test@atelier.local",
    };
    execFileSync("git", ["-C", targetDir, "init"], { env: gitEnv });
    execFileSync("git", ["-C", targetDir, "add", "."], { env: gitEnv });
    execFileSync("git", ["-C", targetDir, "commit", "-m", "init"], { env: gitEnv });

    await fs.writeFile(
      path.join(targetDir, "src/solution.mjs"),
      "export function milestoneReady() {\n  // audited change\n  return true;\n}\n",
      "utf8",
    );
    await fs.writeFile(
      path.join(targetDir, "large_dump.txt"),
      "a".repeat(MAX_DIFF_BYTES + 2048),
      "utf8",
    );

    const diffRes = await handleCollectWorkspaceDiff({ localPath: targetDir });
    expect(diffRes.status).toBe(200);
    const diff = diffRes.body.diff as {
      isGitRepo: boolean;
      changedFiles: string[];
      diffText: string;
      truncated: boolean;
      totalBytes: number;
    };
    expect(diff.isGitRepo).toBe(true);
    expect(diff.changedFiles).toContain("src/solution.mjs");
    expect(diff.changedFiles).toContain("large_dump.txt");
    expect(diff.diffText).toContain("// audited change");
    expect(diff.truncated).toBe(true);
    expect(diff.totalBytes).toBeLessThanOrEqual(MAX_DIFF_BYTES + 128);
  });
});
