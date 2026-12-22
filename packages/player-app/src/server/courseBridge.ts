import fs from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { compileCommandFor, validateCourseRequest } from "../intake/request";
import { isValidSlug } from "../intake/slug";

const MAX_BODY_BYTES = 1024 * 1024;
const VALID_MCP_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export interface McpServerConfigEntry {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpServerSummary {
  id: string;
  command: string;
  args: string[];
  envKeys: string[];
  missingEnvVars: string[];
  transport: "stdio" | "remote-sse";
  remoteUrl?: string;
  localPath?: string;
  policy: "read-only";
}

export interface McpProbeResult {
  id: string;
  status:
    | "ready"
    | "auth-required"
    | "missing-env"
    | "missing-path"
    | "missing-binary"
    | "unreachable";
  detail: string;
  commandFound: boolean;
  missingEnvVars: string[];
}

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

function sendSse(res: ServerResponse, payload: Record<string, unknown>): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export async function handleCompileCourseSse(
  raw: unknown,
  coursesRoot: string,
  res: ServerResponse,
): Promise<void> {
  const validation = validateCourseRequest(raw);
  if (!validation.ok || !validation.request) {
    send(res, {
      status: 400,
      body: { error: "invalid-request", issues: validation.issues },
    });
    return;
  }

  const request = validation.request;
  const dir = resolveCourseDir(coursesRoot, request.slug);
  if (!dir) {
    send(res, {
      status: 400,
      body: {
        error: "invalid-slug",
        issues: [{ path: "slug", message: "Unsafe slug" }],
      },
    });
    return;
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  const now = () => new Date().toISOString();
  sendSse(res, {
    kind: "started",
    slug: request.slug,
    message: `Starting compile handoff for "${request.topic}"`,
    timestamp: now(),
  });

  await fs.mkdir(dir, { recursive: true });
  const requestPath = path.join(dir, "request.json");
  await fs.writeFile(
    requestPath,
    `${JSON.stringify(request, null, 2)}\n`,
    "utf8",
  );

  sendSse(res, {
    kind: "progress",
    slug: request.slug,
    stage: "save-request",
    percent: 40,
    message: `Saved courses/${request.slug}/request.json`,
    timestamp: now(),
  });

  const manifestPath = path.join(dir, "manifest.json");
  const hasManifest = await exists(manifestPath);
  const compileCmd = compileCommandFor(request.slug);

  if (hasManifest) {
    sendSse(res, {
      kind: "progress",
      slug: request.slug,
      stage: "verify-manifest",
      percent: 90,
      message: `Found existing compiled manifest at courses/${request.slug}/manifest.json`,
      timestamp: now(),
    });
    sendSse(res, {
      kind: "completed",
      slug: request.slug,
      manifestPath: `courses/${request.slug}/manifest.json`,
      message: `Manifest ready. Re-run "${compileCmd}" to recompile with updated sources.`,
      timestamp: now(),
    });
  } else {
    sendSse(res, {
      kind: "log",
      slug: request.slug,
      level: "info",
      message: `Run in your coding harness: ${compileCmd}`,
      timestamp: now(),
    });
    sendSse(res, {
      kind: "completed",
      slug: request.slug,
      manifestPath: `courses/${request.slug}/manifest.json`,
      message: `Request staged for Curriculum Compiler (${compileCmd}).`,
      timestamp: now(),
    });
  }

  res.end();
}

async function findExecutableOnPath(command: string): Promise<boolean> {
  if (!command.trim()) return false;
  if (command.includes("/") || command.includes("\\")) {
    return exists(command);
  }
  const pathEnv = process.env.PATH ?? "";
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    if (await exists(path.join(dir, command))) {
      return true;
    }
  }
  return false;
}

function extractMissingEnvVars(env?: Record<string, string>): string[] {
  if (!env) return [];
  const missing: string[] = [];
  for (const value of Object.values(env)) {
    const match = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(value.trim());
    if (match?.[1]) {
      const varName = match[1];
      if (!process.env[varName]?.trim()) {
        missing.push(varName);
      }
    }
  }
  return missing;
}

function detectRemoteUrl(args: string[]): string | undefined {
  return args.find((a) => a.startsWith("http://") || a.startsWith("https://"));
}

function detectLocalPath(args: string[]): string | undefined {
  return args.find(
    (a) => a.startsWith("./") || a.startsWith("../") || a.startsWith("/"),
  );
}

function summarizeMcpServer(
  id: string,
  entry: McpServerConfigEntry,
): McpServerSummary {
  const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
  const env = entry.env && typeof entry.env === "object" ? entry.env : {};
  const remoteUrl = detectRemoteUrl(args);
  const localPath = detectLocalPath(args);
  return {
    id,
    command: String(entry.command ?? ""),
    args,
    envKeys: Object.keys(env),
    missingEnvVars: extractMissingEnvVars(env),
    transport: remoteUrl ? "remote-sse" : "stdio",
    remoteUrl,
    localPath,
    policy: "read-only",
  };
}

async function readMcpConfigFile(
  mcpFilePath: string,
): Promise<{ mcpServers: Record<string, McpServerConfigEntry> }> {
  if (!(await exists(mcpFilePath))) {
    return { mcpServers: {} };
  }
  const raw = await fs.readFile(mcpFilePath, "utf8");
  const parsed = JSON.parse(raw) as {
    mcpServers?: Record<string, McpServerConfigEntry>;
  };
  return {
    mcpServers:
      parsed && typeof parsed.mcpServers === "object" && parsed.mcpServers
        ? parsed.mcpServers
        : {},
  };
}

export async function listMcpServers(
  workspaceRoot: string,
): Promise<McpServerSummary[]> {
  const mcpPath = path.join(workspaceRoot, ".mcp.json");
  const cfg = await readMcpConfigFile(mcpPath);
  return Object.entries(cfg.mcpServers)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, entry]) => summarizeMcpServer(id, entry));
}

export async function handleSaveMcpServer(
  raw: unknown,
  workspaceRoot: string,
): Promise<BridgeResult> {
  if (!raw || typeof raw !== "object") {
    return { status: 400, body: { error: "invalid-mcp-server" } };
  }
  const input = raw as {
    id?: unknown;
    command?: unknown;
    args?: unknown;
    env?: unknown;
  };
  const id = typeof input.id === "string" ? input.id.trim() : "";
  const command = typeof input.command === "string" ? input.command.trim() : "";
  if (!VALID_MCP_ID_RE.test(id)) {
    return {
      status: 400,
      body: {
        error:
          "Invalid MCP server ID (use letters, digits, hyphens, or underscores).",
      },
    };
  }
  if (!command) {
    return { status: 400, body: { error: "MCP server command is required." } };
  }

  const args = Array.isArray(input.args)
    ? input.args
        .filter((a): a is string => typeof a === "string")
        .map((a) => a.trim())
        .filter(Boolean)
    : [];
  const env: Record<string, string> = {};
  if (input.env && typeof input.env === "object" && !Array.isArray(input.env)) {
    for (const [k, v] of Object.entries(input.env as Record<string, unknown>)) {
      const key = k.trim();
      if (key && typeof v === "string") {
        env[key] = v.trim();
      }
    }
  }

  const mcpPath = path.join(workspaceRoot, ".mcp.json");
  const cfg = await readMcpConfigFile(mcpPath);
  const entry: McpServerConfigEntry =
    Object.keys(env).length > 0 ? { command, args, env } : { command, args };
  cfg.mcpServers[id] = entry;
  await fs.writeFile(mcpPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
  return {
    status: 200,
    body: { server: summarizeMcpServer(id, entry) },
  };
}

export async function handleRemoveMcpServer(
  id: string,
  workspaceRoot: string,
): Promise<BridgeResult> {
  if (!VALID_MCP_ID_RE.test(id)) {
    return { status: 400, body: { error: "invalid-mcp-server-id" } };
  }
  const mcpPath = path.join(workspaceRoot, ".mcp.json");
  const cfg = await readMcpConfigFile(mcpPath);
  const existed = Object.prototype.hasOwnProperty.call(cfg.mcpServers, id);
  if (existed) {
    delete cfg.mcpServers[id];
    await fs.writeFile(mcpPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
  }
  return { status: 200, body: { removed: existed, id } };
}

export async function handleProbeMcpServer(
  id: string,
  workspaceRoot: string,
): Promise<BridgeResult> {
  const mcpPath = path.join(workspaceRoot, ".mcp.json");
  const cfg = await readMcpConfigFile(mcpPath);
  const entry = cfg.mcpServers[id];
  if (!entry) {
    return { status: 404, body: { error: `MCP server "${id}" not found.` } };
  }
  const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
  const commandFound = await findExecutableOnPath(entry.command);
  const missingEnvVars = extractMissingEnvVars(entry.env);

  if (!commandFound) {
    const result: McpProbeResult = {
      id,
      status: "missing-binary",
      detail: `Executable \`${entry.command}\` was not found on PATH.`,
      commandFound: false,
      missingEnvVars,
    };
    return { status: 200, body: { probe: result } };
  }

  if (missingEnvVars.length > 0) {
    const result: McpProbeResult = {
      id,
      status: "missing-env",
      detail: `Set required read-only environment variable(s): ${missingEnvVars.join(", ")}`,
      commandFound: true,
      missingEnvVars,
    };
    return { status: 200, body: { probe: result } };
  }

  const localPath = detectLocalPath(args);
  if (localPath) {
    const resolved = path.isAbsolute(localPath)
      ? localPath
      : path.resolve(workspaceRoot, localPath);
    if (!(await exists(resolved))) {
      const result: McpProbeResult = {
        id,
        status: "missing-path",
        detail: `Local source path \`${localPath}\` does not exist yet.`,
        commandFound: true,
        missingEnvVars,
      };
      return { status: 200, body: { probe: result } };
    }
    const result: McpProbeResult = {
      id,
      status: "ready",
      detail: `Executable \`${entry.command}\` and local path \`${localPath}\` verified.`,
      commandFound: true,
      missingEnvVars,
    };
    return { status: 200, body: { probe: result } };
  }

  const remoteUrl = detectRemoteUrl(args);
  if (remoteUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(remoteUrl, {
        method: "HEAD",
        signal: controller.signal,
      });
      const result: McpProbeResult =
        resp.status === 401 || resp.status === 403
          ? {
              id,
              status: "auth-required",
              detail: `Remote endpoint reachable (HTTP ${resp.status}); OAuth/token sign-in required on connect.`,
              commandFound: true,
              missingEnvVars,
            }
          : {
              id,
              status: "ready",
              detail: `Remote endpoint reachable (HTTP ${resp.status}).`,
              commandFound: true,
              missingEnvVars,
            };
      return { status: 200, body: { probe: result } };
    } catch (err) {
      const result: McpProbeResult = {
        id,
        status: "unreachable",
        detail: `Could not reach ${remoteUrl}: ${err instanceof Error ? err.message : String(err)}`,
        commandFound: true,
        missingEnvVars,
      };
      return { status: 200, body: { probe: result } };
    } finally {
      clearTimeout(timer);
    }
  }

  const result: McpProbeResult = {
    id,
    status: "ready",
    detail: `Executable \`${entry.command}\` found on PATH; ready for read-only MCP stdio.`,
    commandFound: true,
    missingEnvVars,
  };
  return { status: 200, body: { probe: result } };
}

export interface LocalFileUpdate {
  path: string;
  modifiedAt: string;
  sizeBytes: number;
}

function sanitizeUploadFilename(raw: string): string | null {
  const base = path.basename(raw.trim()).replace(/[^A-Za-z0-9._-]/g, "-");
  if (!base || base === "." || base === ".." || base.startsWith(".")) {
    return null;
  }
  return base.slice(0, 120);
}

async function scanModifiedFilesRecursive(
  targetPath: string,
  workspaceRoot: string,
  compiledAtMs: number,
  out: LocalFileUpdate[],
  depth: number = 0,
): Promise<void> {
  if (depth > 4 || out.length >= 25) return;
  let stat: import("node:fs").Stats;
  try {
    stat = await fs.stat(targetPath);
  } catch {
    return;
  }
  if (stat.isFile()) {
    if (stat.mtimeMs > compiledAtMs + 1000) {
      out.push({
        path: path.relative(workspaceRoot, targetPath) || targetPath,
        modifiedAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
      });
    }
    return;
  }
  if (stat.isDirectory()) {
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(targetPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      await scanModifiedFilesRecursive(
        path.join(targetPath, entry.name),
        workspaceRoot,
        compiledAtMs,
        out,
        depth + 1,
      );
    }
  }
}

export async function handleCheckCourseFreshness(
  raw: unknown,
  workspaceRoot: string,
): Promise<BridgeResult> {
  if (!raw || typeof raw !== "object") {
    return { status: 400, body: { error: "invalid-freshness-request" } };
  }
  const input = raw as {
    compiledAt?: unknown;
    localPaths?: unknown;
  };
  const compiledAtMs =
    typeof input.compiledAt === "string" ? Date.parse(input.compiledAt) : NaN;
  const safeCompiledMs = Number.isFinite(compiledAtMs) ? compiledAtMs : 0;
  const localPaths = Array.isArray(input.localPaths)
    ? input.localPaths.filter((p): p is string => typeof p === "string")
    : [];

  const canonicalRoot = path.resolve(workspaceRoot);
  const updates: LocalFileUpdate[] = [];

  for (const rawPath of localPaths) {
    const trimmed = rawPath.trim();
    if (!trimmed) continue;
    const resolved = path.resolve(canonicalRoot, trimmed);
    if (
      resolved !== canonicalRoot &&
      !resolved.startsWith(`${canonicalRoot}${path.sep}`)
    ) {
      continue;
    }
    await scanModifiedFilesRecursive(
      resolved,
      canonicalRoot,
      safeCompiledMs,
      updates,
    );
  }

  return { status: 200, body: { localFileUpdates: updates } };
}

export async function handleDeleteCourse(
  slug: string,
  coursesRoot: string,
): Promise<BridgeResult> {
  const dir = resolveCourseDir(coursesRoot, slug);
  if (!dir) {
    return { status: 400, body: { error: "Invalid course slug." } };
  }
  if (!(await exists(dir))) {
    return { status: 200, body: { deleted: false, slug } };
  }
  await fs.rm(dir, { recursive: true, force: true });
  return { status: 200, body: { deleted: true, slug } };
}

export async function handleDuplicateCourse(
  raw: unknown,
  coursesRoot: string,
): Promise<BridgeResult> {
  if (!raw || typeof raw !== "object") {
    return { status: 400, body: { error: "invalid-duplicate-request" } };
  }
  const input = raw as {
    sourceSlug?: unknown;
    targetSlug?: unknown;
    targetTopic?: unknown;
  };
  const sourceSlug =
    typeof input.sourceSlug === "string" ? input.sourceSlug.trim() : "";
  const targetSlug =
    typeof input.targetSlug === "string" ? input.targetSlug.trim() : "";
  const sourceDir = resolveCourseDir(coursesRoot, sourceSlug);
  const targetDir = resolveCourseDir(coursesRoot, targetSlug);
  if (!sourceDir || !targetDir) {
    return { status: 400, body: { error: "Invalid source or target slug." } };
  }
  if (await exists(targetDir)) {
    return {
      status: 409,
      body: { error: `Course "${targetSlug}" already exists.` },
    };
  }

  const reqFile = path.join(sourceDir, "request.json");
  const manifestFile = path.join(sourceDir, "manifest.json");
  let baseRequest: Record<string, unknown> | null = null;
  if (await exists(reqFile)) {
    baseRequest = JSON.parse(await fs.readFile(reqFile, "utf8")) as Record<
      string,
      unknown
    >;
  } else if (await exists(manifestFile)) {
    const manifest = JSON.parse(
      await fs.readFile(manifestFile, "utf8"),
    ) as { request?: Record<string, unknown> };
    baseRequest = manifest.request ?? null;
  }
  if (!baseRequest) {
    return {
      status: 404,
      body: { error: `Course "${sourceSlug}" has no request.json or manifest.json.` },
    };
  }

  const nextTopic =
    typeof input.targetTopic === "string" && input.targetTopic.trim().length >= 3
      ? input.targetTopic.trim()
      : `${String(baseRequest.topic ?? sourceSlug)} (Copy)`;

  const clonedRequest = {
    ...baseRequest,
    slug: targetSlug,
    topic: nextTopic,
  };
  const validation = validateCourseRequest(clonedRequest);
  if (!validation.ok || !validation.request) {
    return {
      status: 400,
      body: { error: "Duplicated request failed schema validation." },
    };
  }

  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(
    path.join(targetDir, "request.json"),
    `${JSON.stringify(validation.request, null, 2)}\n`,
    "utf8",
  );
  return {
    status: 201,
    body: {
      slug: targetSlug,
      path: `courses/${targetSlug}/request.json`,
    },
  };
}

export async function handleUploadLocalSource(
  raw: unknown,
  workspaceRoot: string,
): Promise<BridgeResult> {
  if (!raw || typeof raw !== "object") {
    return { status: 400, body: { error: "invalid-upload" } };
  }
  const input = raw as { filename?: unknown; content?: unknown };
  const rawName = typeof input.filename === "string" ? input.filename : "";
  const content = typeof input.content === "string" ? input.content : null;
  const safeName = sanitizeUploadFilename(rawName);
  if (!safeName || content === null) {
    return {
      status: 400,
      body: { error: "Valid filename and text content are required." },
    };
  }

  const localSourcesDir = path.resolve(workspaceRoot, "local-sources");
  await fs.mkdir(localSourcesDir, { recursive: true });
  const targetFile = path.resolve(localSourcesDir, safeName);
  if (path.dirname(targetFile) !== localSourcesDir) {
    return { status: 400, body: { error: "Unsafe target path." } };
  }

  await fs.writeFile(targetFile, content, "utf8");
  return {
    status: 201,
    body: {
      relativePath: `./local-sources/${safeName}`,
      bytesWritten: Buffer.byteLength(content, "utf8"),
    },
  };
}

export function courseBridgePlugin(coursesRoot: string): Plugin {
  const workspaceRoot = path.resolve(coursesRoot, "..");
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
          if (url.pathname === "/api/courses" && req.method === "DELETE") {
            const slug = url.searchParams.get("slug") ?? "";
            send(res, await handleDeleteCourse(slug, coursesRoot));
            return;
          }
          if (url.pathname === "/api/courses/duplicate" && req.method === "POST") {
            let raw: unknown;
            try {
              raw = JSON.parse(await readBody(req));
            } catch {
              send(res, { status: 400, body: { error: "invalid-json" } });
              return;
            }
            send(res, await handleDuplicateCourse(raw, coursesRoot));
            return;
          }
          if (url.pathname === "/api/courses/freshness" && req.method === "POST") {
            let raw: unknown;
            try {
              raw = JSON.parse(await readBody(req));
            } catch {
              send(res, { status: 400, body: { error: "invalid-json" } });
              return;
            }
            send(res, await handleCheckCourseFreshness(raw, workspaceRoot));
            return;
          }
          if (url.pathname === "/api/local-sources/upload" && req.method === "POST") {
            let raw: unknown;
            try {
              raw = JSON.parse(await readBody(req));
            } catch (err) {
              const tooLarge =
                err instanceof Error && err.message === "payload-too-large";
              send(res, {
                status: tooLarge ? 413 : 400,
                body: { error: tooLarge ? "payload-too-large" : "invalid-json" },
              });
              return;
            }
            send(res, await handleUploadLocalSource(raw, workspaceRoot));
            return;
          }
          if (url.pathname === "/api/mcp/servers" && req.method === "GET") {
            send(res, {
              status: 200,
              body: { servers: await listMcpServers(workspaceRoot) },
            });
            return;
          }
          if (url.pathname === "/api/mcp/servers" && req.method === "POST") {
            let raw: unknown;
            try {
              raw = JSON.parse(await readBody(req));
            } catch (err) {
              const tooLarge =
                err instanceof Error && err.message === "payload-too-large";
              send(res, {
                status: tooLarge ? 413 : 400,
                body: { error: tooLarge ? "payload-too-large" : "invalid-json" },
              });
              return;
            }
            send(res, await handleSaveMcpServer(raw, workspaceRoot));
            return;
          }
          if (url.pathname === "/api/mcp/servers" && req.method === "DELETE") {
            const id = url.searchParams.get("id") ?? "";
            send(res, await handleRemoveMcpServer(id, workspaceRoot));
            return;
          }
          if (url.pathname === "/api/mcp/probe" && req.method === "POST") {
            let raw: unknown;
            try {
              raw = JSON.parse(await readBody(req));
            } catch {
              send(res, { status: 400, body: { error: "invalid-json" } });
              return;
            }
            const id =
              raw && typeof raw === "object" && typeof (raw as { id?: unknown }).id === "string"
                ? (raw as { id: string }).id
                : "";
            send(res, await handleProbeMcpServer(id, workspaceRoot));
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
          if (url.pathname === "/api/compile-course" && req.method === "POST") {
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
            await handleCompileCourseSse(raw, coursesRoot, res);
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
