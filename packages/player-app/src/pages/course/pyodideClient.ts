import type { FaultAssertionResult } from "@atelier/ui-primitives";
import type {
  PyEvalTestRequest,
  PyodideWorkerRequest,
  PyodideWorkerResponse,
} from "./pyodideWorker";

const DEFAULT_PYODIDE_INDEX_URL =
  "https://cdn.jsdelivr.net/pyodide/v0.27.5/full/";
const PYODIDE_COLD_LOAD_TIMEOUT_MS = 30_000;
const PYODIDE_EXEC_TIMEOUT_MS = 5_000;

export type PyodideExecutor = (
  code: string,
  tests: PyEvalTestRequest[],
  options?: { timeoutMs?: number },
) => Promise<FaultAssertionResult[]>;

let testExecutorOverride: PyodideExecutor | null = null;
let workerInstance: Worker | null = null;
let workerLoaded = false;
let nextRequestId = 1;
let pendingQueue: Promise<unknown> = Promise.resolve();

function resolvePyodideIndexURL(): string {
  const envUrl = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.VITE_PYODIDE_INDEX_URL;
  return envUrl && envUrl.trim().length > 0
    ? envUrl.trim()
    : DEFAULT_PYODIDE_INDEX_URL;
}

function terminateWorker(): void {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
  workerLoaded = false;
}

function ensureWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(
      new URL("./pyodideWorker.ts", import.meta.url),
      { type: "module" },
    );
    workerLoaded = false;
  }
  return workerInstance;
}

function runOnWorker(
  code: string,
  tests: PyEvalTestRequest[],
  execTimeoutMs: number,
): Promise<FaultAssertionResult[]> {
  if (typeof Worker === "undefined") {
    return Promise.resolve(
      tests.map((t) => ({
        id: t.id,
        label: t.label,
        passed: false,
        message:
          "Web Workers are unavailable in this environment; Python Pyodide execution requires a browser worker.",
        durationMs: 0.1,
      })),
    );
  }

  const worker = ensureWorker();
  const requestId = nextRequestId++;
  const indexURL = resolvePyodideIndexURL();

  return new Promise<FaultAssertionResult[]>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
    };

    const armTimer = (ms: number, phase: "load" | "exec") => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        // Terminate a hung worker so infinite loops never block future runs.
        terminateWorker();
        const message =
          phase === "load"
            ? `Timed out after ${ms}ms while loading Pyodide Python runtime from ${indexURL}.`
            : `Python execution timed out after ${ms}ms (worker terminated). Check for infinite loops.`;
        resolve(
          tests.map((t) => ({
            id: t.id,
            label: t.label,
            passed: false,
            message,
            durationMs: ms,
          })),
        );
      }, ms);
    };

    const handleMessage = (event: MessageEvent<PyodideWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === "ready") {
        workerLoaded = true;
        armTimer(execTimeoutMs, "exec");
        return;
      }

      if (settled) return;
      settled = true;
      cleanup();

      if (msg.type === "load-error") {
        terminateWorker();
        resolve(
          tests.map((t) => ({
            id: t.id,
            label: t.label,
            passed: false,
            message: msg.error,
            durationMs: 0.1,
          })),
        );
        return;
      }

      resolve(msg.results);
    };

    const handleError = (event: ErrorEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      terminateWorker();
      const detail = event.message || "Python worker crashed.";
      resolve(
        tests.map((t) => ({
          id: t.id,
          label: t.label,
          passed: false,
          message: detail,
          durationMs: 0.1,
        })),
      );
    };

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);

    armTimer(
      workerLoaded ? execTimeoutMs : PYODIDE_COLD_LOAD_TIMEOUT_MS,
      workerLoaded ? "exec" : "load",
    );

    const payload: PyodideWorkerRequest = {
      requestId,
      indexURL,
      code,
      tests,
    };
    worker.postMessage(payload);
  });
}

/**
 * Executes `py-eval` assertions inside a lazily-spawned isolated Pyodide Web Worker.
 * Non-Python courses never instantiate this worker or download WASM assets.
 */
export function runPythonAssertions(
  code: string,
  tests: PyEvalTestRequest[],
  options?: { timeoutMs?: number },
): Promise<FaultAssertionResult[]> {
  if (tests.length === 0) return Promise.resolve([]);
  if (testExecutorOverride) {
    return testExecutorOverride(code, tests, options);
  }
  const timeoutMs = options?.timeoutMs ?? PYODIDE_EXEC_TIMEOUT_MS;
  const run = pendingQueue.then(() => runOnWorker(code, tests, timeoutMs));
  pendingQueue = run.catch(() => undefined);
  return run;
}

/** Test-only hook to inject a deterministic Python executor in Vitest. */
export function setPyodideExecutorForTests(
  executor: PyodideExecutor | null,
): void {
  testExecutorOverride = executor;
}

export function resetPyodideWorker(): void {
  terminateWorker();
}
