import fs from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { compileCommandFor, validateCourseRequest } from "../intake/request";
import { isValidSlug } from "../intake/slug";

const MAX_BODY_BYTES = 1024 * 1024;

export interface BridgeResult {
  status: number;
  body: Record<string, unknown>;
}

export interface CourseSummary {
  slug: string;
  hasRequest: boolean;
  hasManifest: boolean;
  topic?: string;
  preferredStudio?: string;
  updatedAt?: string;
}

function resolveCourseDir(coursesRoot: string, slug: string): string | null {
  if (!isValidSlug(slug)) return null;
  const root = path.resolve(coursesRoot);
  const dir = path.resolve(root, slug);
  return path.dirname(dir) === root ? dir : null;
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

export async function handleSaveRequest(
  raw: unknown,
  coursesRoot: string,
  options: { overwrite?: boolean } = {},
): Promise<BridgeResult> {
  const validation = validateCourseRequest(raw);
  if (!validation.ok || !validation.request) {
    return { status: 400, body: { error: "invalid-request", issues: validation.issues } };
  }
  const request = validation.request;
  const dir = resolveCourseDir(coursesRoot, request.slug);
  if (!dir) {
    return {
      status: 400,
      body: { error: "invalid-slug", issues: [{ path: "slug", message: "Unsafe slug" }] },
    };
  }

  const file = path.join(dir, "request.json");
  const relPath = `courses/${request.slug}/request.json`;
  if (!options.overwrite && (await exists(file))) {
    return { status: 409, body: { error: "exists", path: relPath } };
  }

  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(request, null, 2)}\n`, "utf8");
  return {
    status: 201,
    body: { path: relPath, compileCommand: compileCommandFor(request.slug) },
  };
}

export async function listCourses(coursesRoot: string): Promise<CourseSummary[]> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(coursesRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const summaries: CourseSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const dir = path.join(coursesRoot, entry.name);
    const requestPath = path.join(dir, "request.json");
    const manifestPath = path.join(dir, "manifest.json");
    const [hasRequest, hasManifest] = await Promise.all([
      exists(requestPath),
      exists(manifestPath),
    ]);
    const summary: CourseSummary = { slug: entry.name, hasRequest, hasManifest };
    const source = hasManifest ? manifestPath : hasRequest ? requestPath : null;
    if (source) {
      try {
        const [text, stat] = await Promise.all([fs.readFile(source, "utf8"), fs.stat(source)]);
        const json = JSON.parse(text) as Record<string, unknown>;
        const req = (hasManifest ? json.request : json) as Record<string, unknown> | undefined;
        if (typeof req?.topic === "string") summary.topic = req.topic;
        if (typeof req?.preferredStudio === "string") summary.preferredStudio = req.preferredStudio;
        summary.updatedAt = stat.mtime.toISOString();
      } catch {
        // Unreadable files are still listed; `pnpm check` reports the details.
      }
    }
    summaries.push(summary);
  }
  return summaries.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("payload-too-large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, result: BridgeResult): void {
  res.statusCode = result.status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(result.body));
}

export function courseBridgePlugin(coursesRoot: string): Plugin {
  return {
    name: "atelier-course-bridge",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        try {
          if (url.pathname === "/api/courses" && req.method === "GET") {
            send(res, { status: 200, body: { courses: await listCourses(coursesRoot) } });
            return;
          }
          if (url.pathname === "/api/save-request" && req.method === "POST") {
            let raw: unknown;
            try {
              raw = JSON.parse(await readBody(req));
            } catch (err) {
              const tooLarge = err instanceof Error && err.message === "payload-too-large";
              send(res, {
                status: tooLarge ? 413 : 400,
                body: { error: tooLarge ? "payload-too-large" : "invalid-json" },
              });
              return;
            }
            const overwrite = url.searchParams.get("overwrite") === "1";
            send(res, await handleSaveRequest(raw, coursesRoot, { overwrite }));
            return;
          }
        } catch (err) {
          send(res, {
            status: 500,
            body: { error: err instanceof Error ? err.message : "bridge-failure" },
          });
          return;
        }
        next();
      });
    },
  };
}
