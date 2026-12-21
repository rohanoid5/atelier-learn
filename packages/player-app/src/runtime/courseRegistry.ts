import type React from "react";
import { CourseManifestSchema, type CourseManifest } from "@atelier/schema";
import { getDesktopCoursesAdapter } from "../platform/desktopCourses";
import { isDesktopRuntime, isStaticSiteMode } from "../platform/runtime";
import { bundledRegistrySource } from "./bundledCourses";
import { resolveStaticAssetUrl } from "./staticCatalog";

export interface CourseWidgetProps {
  params: Record<string, number>;
  setParam: (name: string, value: number) => void;
  resetParams: () => void;
  initialParams: Record<string, number>;
  caption: string;
  nodeId: string;
  slug: string;
}

export type CourseWidgetComponent = React.ComponentType<CourseWidgetProps>;
export type WidgetModuleLoader = () => Promise<Record<string, unknown>>;
export type DynamicWidgetImporter = (
  specifier: string,
) => Promise<Record<string, unknown>>;

export interface CompiledCourseEntry {
  slug: string;
  manifest: CourseManifest;
}

export interface CourseLookupResult {
  status: "ready" | "not-found" | "invalid";
  slug: string;
  manifest?: CourseManifest;
  issues?: string[];
}

export interface CourseRegistrySource {
  manifests: Record<string, unknown>;
  widgets: Record<string, WidgetModuleLoader>;
}

const defaultRegistrySource: CourseRegistrySource = bundledRegistrySource;

const defaultDynamicImporter: DynamicWidgetImporter = (specifier) => {
  // Resolve relative static-site widget paths against document.baseURI (index.html)
  // rather than the bundled assets/index-*.js chunk URL.
  const resolved =
    specifier.startsWith("./") &&
    typeof document !== "undefined" &&
    document.baseURI
      ? new URL(specifier, document.baseURI).href
      : specifier;
  return import(/* @vite-ignore */ resolved) as Promise<Record<string, unknown>>;
};

let activeSource: CourseRegistrySource = defaultRegistrySource;
let activeDynamicImporter: DynamicWidgetImporter = defaultDynamicImporter;
const runtimeManifests = new Map<string, unknown>();

/** Allows tests to inject deterministic manifests and widget loaders without writing to courses/. */
export function setCourseRegistrySource(source: CourseRegistrySource | null): void {
  activeSource = source ?? defaultRegistrySource;
  runtimeManifests.clear();
}

/** Registers a dynamically loaded manifest (e.g. compiled into $APPDATA/courses/<slug>/). */
export function registerRuntimeCourseManifest(slug: string, raw: unknown): void {
  runtimeManifests.set(slug, raw);
}

/** Allows tests to intercept dynamic ESM widget imports (atelier:// and ./courses/...). */
export function setDynamicWidgetImporterForTest(
  importer: DynamicWidgetImporter | null,
): void {
  activeDynamicImporter = importer ?? defaultDynamicImporter;
}

const MANIFEST_PATH_RE = /courses\/([^/]+)\/manifest\.json$/;
const WIDGET_PATH_RE = /courses\/([^/]+)\/widgets\/([^/]+)\.(?:tsx|ts)$/;
const SAFE_SLUG_RE = /^[a-z0-9-]+$/;
const SAFE_WIDGET_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

function slugFromManifestPath(key: string): string | null {
  const match = MANIFEST_PATH_RE.exec(key);
  return match?.[1] ?? null;
}

function widgetInfoFromPath(key: string): { slug: string; fileStem: string } | null {
  const match = WIDGET_PATH_RE.exec(key);
  if (!match?.[1] || !match[2]) return null;
  return { slug: match[1], fileStem: match[2] };
}

function isRenderableComponent(candidate: unknown): candidate is CourseWidgetComponent {
  if (typeof candidate === "function") return true;
  if (candidate && typeof candidate === "object" && "$$typeof" in candidate) return true;
  return false;
}

function extractWidgetComponent(
  mod: Record<string, unknown>,
  widgetComponent: string,
  allowDefault: boolean,
): CourseWidgetComponent | null {
  const named = mod[widgetComponent];
  if (isRenderableComponent(named)) {
    return named;
  }
  if (allowDefault && isRenderableComponent(mod.default)) {
    return mod.default;
  }
  return null;
}

/**
 * Resolves the external ESM module specifier for a course widget based on the
 * active runtime environment:
 * - Tauri Desktop runtime: `atelier://localhost/courses/<slug>/widgets/<Name>.js`
 * - Exported Static Website: `./courses/<slug>/widgets/<Name>.js`
 * - Vite local web dev: `null` (delegates to `import.meta.glob`)
 */
export function resolveWidgetModuleUrl(
  slug: string,
  widgetComponent: string,
): string | null {
  if (!SAFE_SLUG_RE.test(slug)) {
    throw new Error(`Unsafe course slug for widget import: "${slug}"`);
  }
  if (!SAFE_WIDGET_NAME_RE.test(widgetComponent)) {
    throw new Error(
      `Unsafe widget component name for widget import: "${widgetComponent}"`,
    );
  }

  if (isDesktopRuntime()) {
    return `atelier://localhost/courses/${slug}/widgets/${widgetComponent}.js`;
  }
  if (isStaticSiteMode()) {
    return `./courses/${slug}/widgets/${widgetComponent}.js`;
  }
  return null;
}

export function listCompiledCourses(): CompiledCourseEntry[] {
  const entries: CompiledCourseEntry[] = [];
  for (const [key, raw] of Object.entries(activeSource.manifests)) {
    const slug = slugFromManifestPath(key);
    if (!slug) continue;
    const parsed = CourseManifestSchema.safeParse(raw);
    if (parsed.success) {
      entries.push({ slug, manifest: parsed.data });
    }
  }
  return entries.sort((a, b) =>
    b.manifest.compiledAt.localeCompare(a.manifest.compiledAt),
  );
}

function parseManifestLookup(slug: string, raw: unknown): CourseLookupResult {
  const parsed = CourseManifestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "invalid",
      slug,
      issues: parsed.error.issues.map(
        (i) => `${i.path.join(".") || "(root)"}: ${i.message}`,
      ),
    };
  }
  return { status: "ready", slug, manifest: parsed.data };
}

export function getCompiledCourse(slug: string): CourseLookupResult {
  if (runtimeManifests.has(slug)) {
    return parseManifestLookup(slug, runtimeManifests.get(slug));
  }
  for (const [key, raw] of Object.entries(activeSource.manifests)) {
    const entrySlug = slugFromManifestPath(key);
    if (entrySlug !== slug) continue;
    return parseManifestLookup(slug, raw);
  }
  return { status: "not-found", slug };
}

/**
 * Loads a course manifest asynchronously:
 * - Tauri Desktop runtime: checks `$APPDATA/courses/<slug>/manifest.json` first.
 * - Static-site runtime: fetches `./courses/<slug>/manifest.json` when not already cached.
 * - Falls back to bundled manifests (dev/tests).
 */
export async function loadCompiledCourse(
  slug: string,
): Promise<CourseLookupResult> {
  if (!SAFE_SLUG_RE.test(slug)) {
    return { status: "not-found", slug };
  }

  if (isDesktopRuntime()) {
    try {
      const desktopManifest = await getDesktopCoursesAdapter().readManifest(slug);
      if (desktopManifest != null) {
        runtimeManifests.set(slug, desktopManifest);
        return parseManifestLookup(slug, desktopManifest);
      }
    } catch {
      // Fall back to bundled manifest lookup if $APPDATA read fails
    }
  }

  const syncResult = getCompiledCourse(slug);
  if (syncResult.status !== "not-found") {
    return syncResult;
  }

  if (isStaticSiteMode() && typeof fetch === "function") {
    try {
      const url = resolveStaticAssetUrl(`./courses/${slug}/manifest.json`);
      const res = await fetch(url, { cache: "no-store" });
      if (res && res.ok) {
        const raw: unknown = await res.json();
        runtimeManifests.set(slug, raw);
        return parseManifestLookup(slug, raw);
      }
    } catch {
      // Network or static asset missing
    }
  }

  return syncResult;
}

export async function loadCourseWidget(
  slug: string,
  widgetComponent: string,
): Promise<CourseWidgetComponent | null> {
  const externalUrl = resolveWidgetModuleUrl(slug, widgetComponent);
  if (externalUrl !== null) {
    const mod = await activeDynamicImporter(externalUrl);
    return extractWidgetComponent(mod, widgetComponent, true);
  }

  const courseLoaders: Array<{ fileStem: string; loader: WidgetModuleLoader }> = [];
  for (const [key, loader] of Object.entries(activeSource.widgets)) {
    const info = widgetInfoFromPath(key);
    if (info && info.slug === slug) {
      courseLoaders.push({ fileStem: info.fileStem, loader });
    }
  }

  if (courseLoaders.length === 0) return null;

  // Priority order: exact file match -> widgets/index -> remaining widget modules
  const prioritized = [...courseLoaders].sort((a, b) => {
    const rank = (stem: string) => {
      if (stem === widgetComponent) return 0;
      if (stem === "index") return 1;
      return 2;
    };
    return rank(a.fileStem) - rank(b.fileStem);
  });

  for (const { fileStem, loader } of prioritized) {
    const mod = await loader();
    const resolved = extractWidgetComponent(
      mod,
      widgetComponent,
      fileStem === widgetComponent,
    );
    if (resolved) {
      return resolved;
    }
  }

  return null;
}
