import { Channel, invoke } from "@tauri-apps/api/core";
import type { CourseRequest } from "@atelier/schema";
import { compileCommandFor } from "../intake/request";
import { isDesktopRuntime, isStaticSiteMode } from "./runtime";

export type CompilePhase =
  | "DiscoveringSources"
  | "ReconcilingStaleness"
  | "PlanningDAG"
  | "SynthesizingWidgets"
  | "ValidatingArtifacts"
  | "Completed";

export type CompileEvent =
  | {
      kind: "started";
      slug: string;
      message: string;
      timestamp: string;
    }
  | {
      kind: "progress";
      slug: string;
      phase?: CompilePhase;
      stage: string;
      percent: number;
      message: string;
      timestamp: string;
    }
  | {
      kind: "log";
      slug: string;
      level: "info" | "warn" | "error";
      message: string;
      timestamp: string;
    }
  | {
      kind: "self-healing-attempt";
      slug: string;
      attempt: number;
      maxAttempts: number;
      diagnostics: string[];
      message: string;
      timestamp: string;
    }
  | {
      kind: "cancelled";
      slug: string;
      message: string;
      timestamp: string;
    }
  | {
      kind: "completed";
      slug: string;
      manifestPath: string;
      message: string;
      timestamp: string;
    }
  | {
      kind: "failed";
      slug: string;
      error: string;
      timestamp: string;
    };

export interface SaveRequestOutcome {
  status: "saved" | "conflict" | "error";
  path?: string;
  compileCommand?: string;
  message?: string;
}

export interface CompileHandle {
  cancel: () => void;
  done: Promise<void>;
}

export interface CompilerAdapter {
  readonly mode: "tauri" | "vite-dev-sse" | "disabled";
  readonly canCompile: boolean;
  saveCourseRequest(
    request: CourseRequest,
    options?: { overwrite?: boolean },
  ): Promise<SaveRequestOutcome>;
  startCourseCompile(
    request: CourseRequest,
    onEvent: (event: CompileEvent) => void,
  ): CompileHandle;
}

export type TauriInvokeFn = <T>(
  cmd: string,
  args?: Record<string, unknown>,
) => Promise<T>;

export type ChannelFactory = <T>() => Channel<T>;

interface TauriSaveResponse {
  status: "saved" | "conflict";
  path: string;
  compileCommand?: string;
}

export class TauriCompilerAdapter implements CompilerAdapter {
  readonly mode = "tauri" as const;
  readonly canCompile = true;
  private readonly invokeFn: TauriInvokeFn;
  private readonly createChannel: ChannelFactory;

  constructor(
    invokeFn: TauriInvokeFn = invoke,
    createChannel: ChannelFactory = () => new Channel(),
  ) {
    this.invokeFn = invokeFn;
    this.createChannel = createChannel;
  }

  async saveCourseRequest(
    request: CourseRequest,
    options?: { overwrite?: boolean },
  ): Promise<SaveRequestOutcome> {
    try {
      const res = await this.invokeFn<TauriSaveResponse>(
        "save_course_request",
        {
          request,
          overwrite: Boolean(options?.overwrite),
        },
      );
      if (res.status === "conflict") {
        return {
          status: "conflict",
          path: res.path,
        };
      }
      return {
        status: "saved",
        path: res.path,
        compileCommand: res.compileCommand ?? compileCommandFor(request.slug),
      };
    } catch (err) {
      return {
        status: "error",
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  startCourseCompile(
    request: CourseRequest,
    onEvent: (event: CompileEvent) => void,
  ): CompileHandle {
    let cancelled = false;
    const channel = this.createChannel<CompileEvent>();
    channel.onmessage = (event) => {
      if (!cancelled) {
        onEvent(event);
      }
    };

    const done = this.invokeFn<void>("start_course_compile", {
      request,
      onEvent: channel,
    }).catch((err) => {
      if (!cancelled) {
        onEvent({
          kind: "failed",
          slug: request.slug,
          error: err instanceof Error ? err.message : String(err),
          timestamp: new Date().toISOString(),
        });
      }
    });

    return {
      cancel: () => {
        cancelled = true;
        void this.invokeFn<boolean>("cancel_course_compile", {
          slug: request.slug,
        }).catch(() => undefined);
      },
      done,
    };
  }
}

function parseSseFrames(
  chunkText: string,
  emit: (data: string) => void,
): string {
  const frames = chunkText.split("\n\n");
  const remainder = frames.pop() ?? "";
  for (const frame of frames) {
    const dataLines = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());
    if (dataLines.length > 0) {
      emit(dataLines.join("\n"));
    }
  }
  return remainder;
}

export class ViteDevCompilerAdapter implements CompilerAdapter {
  readonly mode = "vite-dev-sse" as const;
  readonly canCompile = true;

  async saveCourseRequest(
    request: CourseRequest,
    options?: { overwrite?: boolean },
  ): Promise<SaveRequestOutcome> {
    try {
      const res = await fetch(
        `/api/save-request${options?.overwrite ? "?overwrite=1" : ""}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        path?: string;
        compileCommand?: string;
        issues?: Array<{ path: string; message: string }>;
        error?: string;
      };
      if (res.status === 409) {
        return {
          status: "conflict",
          path: body.path ?? `courses/${request.slug}/request.json`,
        };
      }
      if (!res.ok) {
        const detail = body.issues
          ?.map((i) => `${i.path}: ${i.message}`)
          .join("; ");
        return {
          status: "error",
          message: detail || body.error || `HTTP ${res.status}`,
        };
      }
      return {
        status: "saved",
        path: body.path ?? `courses/${request.slug}/request.json`,
        compileCommand: body.compileCommand ?? compileCommandFor(request.slug),
      };
    } catch {
      return {
        status: "error",
        message:
          "Disk bridge unreachable. Run `pnpm dev` — the bridge only exists on the Vite dev server.",
      };
    }
  }

  startCourseCompile(
    request: CourseRequest,
    onEvent: (event: CompileEvent) => void,
  ): CompileHandle {
    const controller = new AbortController();

    const dispatchJson = (raw: string) => {
      try {
        const parsed = JSON.parse(raw) as CompileEvent;
        if (parsed && typeof parsed.kind === "string") {
          onEvent(parsed);
        }
      } catch {
        // Ignore malformed SSE comment or heartbeat frames
      }
    };

    const done = (async () => {
      try {
        const res = await fetch("/api/compile-course", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify(request),
          signal: controller.signal,
        });

        if (!res.ok) {
          onEvent({
            kind: "failed",
            slug: request.slug,
            error: `Compile SSE endpoint returned HTTP ${res.status}`,
            timestamp: new Date().toISOString(),
          });
          return;
        }

        if (res.body && typeof res.body.getReader === "function") {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          while (true) {
            const { value, done: streamDone } = await reader.read();
            if (streamDone) break;
            buffer += decoder.decode(value, { stream: true });
            buffer = parseSseFrames(buffer, dispatchJson);
          }
          if (buffer.trim().length > 0) {
            parseSseFrames(`${buffer}\n\n`, dispatchJson);
          }
        } else {
          const fullText = await res.text();
          parseSseFrames(`${fullText}\n\n`, dispatchJson);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        onEvent({
          kind: "failed",
          slug: request.slug,
          error:
            err instanceof Error
              ? err.message
              : "Failed to connect to Vite dev SSE compiler bridge.",
          timestamp: new Date().toISOString(),
        });
      }
    })();

    return {
      cancel: () => controller.abort(),
      done,
    };
  }
}

export class DisabledCompilerAdapter implements CompilerAdapter {
  readonly mode = "disabled" as const;
  readonly canCompile = false;

  async saveCourseRequest(
    _request: CourseRequest,
    _options?: { overwrite?: boolean },
  ): Promise<SaveRequestOutcome> {
    return {
      status: "error",
      message:
        "Course authoring is disabled in read-only static-site builds.",
    };
  }

  startCourseCompile(
    request: CourseRequest,
    onEvent: (event: CompileEvent) => void,
  ): CompileHandle {
    onEvent({
      kind: "failed",
      slug: request.slug,
      error:
        "Course compilation is disabled in read-only static-site builds.",
      timestamp: new Date().toISOString(),
    });
    return {
      cancel: () => undefined,
      done: Promise.resolve(),
    };
  }
}

const tauriCompilerSingleton = new TauriCompilerAdapter();
const viteCompilerSingleton = new ViteDevCompilerAdapter();
const disabledCompilerSingleton = new DisabledCompilerAdapter();
let overrideCompiler: CompilerAdapter | null = null;

export function setCompilerAdapterForTest(
  adapter: CompilerAdapter | null,
): void {
  overrideCompiler = adapter;
}

export function getCompilerAdapter(): CompilerAdapter {
  if (overrideCompiler) {
    return overrideCompiler;
  }
  if (isStaticSiteMode()) {
    return disabledCompilerSingleton;
  }
  if (isDesktopRuntime()) {
    return tauriCompilerSingleton;
  }
  return viteCompilerSingleton;
}
