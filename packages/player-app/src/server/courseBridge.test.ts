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
});
