import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EMPTY_DRAFT, buildCourseRequest, withTopic } from "../intake/request";
import { handleSaveRequest, listCourses } from "./courseBridge";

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
});
