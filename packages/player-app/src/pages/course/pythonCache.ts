const base = import.meta.env.VITE_PYODIDE_INDEX_URL?.trim() ||
  "https://cdn.jsdelivr.net/pyodide/v0.27.5/full/";
export const pythonBase = new URL(base.endsWith("/") ? base : `${base}/`, location.href).href;
const assets = [
  "pyodide.mjs", "pyodide.asm.js", "pyodide.asm.wasm", "pyodide-lock.json", "python_stdlib.zip",
];
const cacheName = `atelier.python.v1:${pythonBase}`;

export async function cachedPython(): Promise<Cache | null> {
  if (!globalThis.caches || !(await caches.has(cacheName))) return null;
  const cache = await caches.open(cacheName);
  const keys = new Set((await cache.keys()).map((request) => request.url));
  return assets.every((name) => keys.has(pythonBase + name)) ? cache : null;
}

export async function downloadPython() {
  const cache = await caches.open(cacheName);
  // Cache.addAll commits the batch atomically; a partial download is never advertised.
  await cache.addAll(assets.map((name) => new Request(pythonBase + name, { credentials: "omit" })));
}

export function removePython() {
  return caches.delete(cacheName);
}
