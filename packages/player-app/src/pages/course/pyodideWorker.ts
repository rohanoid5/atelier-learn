/// <reference lib="webworker" />

export interface PyEvalTestRequest {
  id: string;
  label: string;
  testCode: string;
  failureMessage?: string;
}

export interface PyodideWorkerRequest {
  requestId: number;
  indexURL: string;
  code: string;
  tests: PyEvalTestRequest[];
}

export interface PyodideWorkerResultItem {
  id: string;
  label: string;
  passed: boolean;
  message: string;
  durationMs: number;
}

export type PyodideWorkerResponse =
  | {
      type: "ready";
      requestId: number;
    }
  | {
      type: "result";
      requestId: number;
      results: PyodideWorkerResultItem[];
    }
  | {
      type: "load-error";
      requestId: number;
      error: string;
    };

interface PyodideInstance {
  runPythonAsync(code: string): Promise<unknown>;
  globals: {
    set(key: string, value: unknown): void;
    delete(key: string): void;
  };
}

interface PyodideModule {
  loadPyodide: (options: { indexURL: string }) => Promise<PyodideInstance>;
}

const HARNESS_PY = `
import json, time, traceback

def __atelier_run_tests(user_code, tests_json):
    tests = json.loads(tests_json)
    results = []
    ns = {"__name__": "__atelier_user__"}
    t_compile = time.perf_counter()
    try:
        exec(compile(user_code, "<solution.py>", "exec"), ns)
    except Exception as exc:
        elapsed = max(0.1, round((time.perf_counter() - t_compile) * 1000.0, 1))
        err_msg = f"{type(exc).__name__}: {exc}"
        for t in tests:
            results.append({
                "id": t["id"],
                "label": t["label"],
                "passed": False,
                "message": err_msg,
                "durationMs": elapsed,
            })
        return json.dumps(results)

    for t in tests:
        t0 = time.perf_counter()
        test_ns = dict(ns)
        try:
            exec(compile(t["testCode"], f"<test:{t['id']}>", "exec"), test_ns)
            elapsed = max(0.1, round((time.perf_counter() - t0) * 1000.0, 1))
            results.append({
                "id": t["id"],
                "label": t["label"],
                "passed": True,
                "message": "Python assertion passed.",
                "durationMs": elapsed,
            })
        except AssertionError as exc:
            elapsed = max(0.1, round((time.perf_counter() - t0) * 1000.0, 1))
            detail = str(exc).strip() or t.get("failureMessage") or "AssertionError in Python test."
            results.append({
                "id": t["id"],
                "label": t["label"],
                "passed": False,
                "message": detail,
                "durationMs": elapsed,
            })
        except Exception as exc:
            elapsed = max(0.1, round((time.perf_counter() - t0) * 1000.0, 1))
            err_msg = f"{type(exc).__name__}: {exc}"
            results.append({
                "id": t["id"],
                "label": t["label"],
                "passed": False,
                "message": err_msg,
                "durationMs": elapsed,
            })
    return json.dumps(results)
`;

let cachedPyodide: PyodideInstance | null = null;
let cachedIndexURL: string | null = null;

async function ensurePyodide(indexURL: string): Promise<PyodideInstance> {
  if (cachedPyodide && cachedIndexURL === indexURL) {
    return cachedPyodide;
  }
  const normalizedBase = indexURL.endsWith("/") ? indexURL : `${indexURL}/`;
  const moduleUrl = `${normalizedBase}pyodide.mjs`;
  const mod = (await import(/* @vite-ignore */ moduleUrl)) as PyodideModule;
  const pyodide = await mod.loadPyodide({ indexURL: normalizedBase });
  await pyodide.runPythonAsync(HARNESS_PY);
  cachedPyodide = pyodide;
  cachedIndexURL = indexURL;
  return pyodide;
}

const workerScope = self as DedicatedWorkerGlobalScope;

workerScope.onmessage = async (event: MessageEvent<PyodideWorkerRequest>) => {
  const { requestId, indexURL, code, tests } = event.data;

  let pyodide: PyodideInstance;
  try {
    pyodide = await ensurePyodide(indexURL);
    workerScope.postMessage({
      type: "ready",
      requestId,
    } satisfies PyodideWorkerResponse);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to initialize Pyodide.";
    workerScope.postMessage({
      type: "load-error",
      requestId,
      error: `Unable to load Pyodide Python runtime from ${indexURL} (${message}). Check network access or set VITE_PYODIDE_INDEX_URL.`,
    } satisfies PyodideWorkerResponse);
    return;
  }

  try {
    pyodide.globals.set("__atelier_user_code", code);
    pyodide.globals.set("__atelier_tests_json", JSON.stringify(tests));
    const rawJson = (await pyodide.runPythonAsync(
      "__atelier_run_tests(__atelier_user_code, __atelier_tests_json)",
    )) as string;
    pyodide.globals.delete("__atelier_user_code");
    pyodide.globals.delete("__atelier_tests_json");

    const results = JSON.parse(rawJson) as PyodideWorkerResultItem[];
    workerScope.postMessage({
      type: "result",
      requestId,
      results,
    } satisfies PyodideWorkerResponse);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Python worker execution error.";
    workerScope.postMessage({
      type: "result",
      requestId,
      results: tests.map((t) => ({
        id: t.id,
        label: t.label,
        passed: false,
        message,
        durationMs: 0.1,
      })),
    } satisfies PyodideWorkerResponse);
  }
};
