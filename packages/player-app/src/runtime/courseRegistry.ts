import { useSyncExternalStore } from "react";
import type React from "react";
import {
  BookBlueprintSchema,
  ChapterManifestSchema,
  CourseManifestSchema,
  chapterCoversOutline,
  type BookBlueprint,
  type ChapterManifest,
  type CourseManifest,
} from "@atelier/schema";
import { getFlag } from "../flags";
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

export interface BookLookupResult {
  status: "ready" | "not-found" | "invalid";
  slug: string;
  book?: BookBlueprint;
  issues?: string[];
}

export type ChapterLookupResult =
  | { status: "ready"; manifest: ChapterManifest }
  | { status: "planned" }
  | { status: "invalid"; issues: string[] };

export interface CourseRegistrySource {
  manifests: Record<string, unknown>;
  books?: Record<string, unknown>;
  /** Chapter manifests load on demand so a long book does not slow the first paint. */
  chapters?: Record<string, () => Promise<unknown>>;
  widgets: Record<string, WidgetModuleLoader>;
}

let defaultRegistrySource: CourseRegistrySource = bundledRegistrySource;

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
const EMPTY_SOURCE: CourseRegistrySource = { manifests: {}, widgets: {} };

function visibleSource(): CourseRegistrySource {
  const samplesHidden =
    activeSource === defaultRegistrySource && getFlag("debug-hide-samples") === "on";
  return samplesHidden ? EMPTY_SOURCE : activeSource;
}

const runtimeManifests = new Map<string, unknown>();
const runtimeBooks = new Map<string, unknown>();

let registryVersion = 0;
const registryListeners = new Set<() => void>();

function subscribeToRegistry(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => registryListeners.delete(listener);
}

/** Changes whenever files under courses/ change on the dev server. */
export function useRegistryVersion(): number {
  return useSyncExternalStore(
    subscribeToRegistry,
    () => registryVersion,
    () => registryVersion,
  );
}

// Accept course changes here. Otherwise Vite reloads the whole page when a syllabus
// is saved, which would discard the compile job that starts right after it.
if (import.meta.hot) {
  import.meta.hot.accept("./bundledCourses", (updated) => {
    if (!updated) return;
    const next = updated.bundledRegistrySource as CourseRegistrySource;
    if (activeSource === defaultRegistrySource) activeSource = next;
    defaultRegistrySource = next;
    registryVersion += 1;
    for (const listener of registryListeners) listener();
  });
}

/** Allows tests to inject deterministic manifests and widget loaders without writing to courses/. */
export function setCourseRegistrySource(source: CourseRegistrySource | null): void {
  activeSource = source ?? defaultRegistrySource;
  runtimeManifests.clear();
  runtimeBooks.clear();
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
const BOOK_PATH_RE = /courses\/([^/]+)\/book\.json$/;
const CHAPTER_WIDGET_PATH_RE =
  /courses\/([^/]+)\/chapters\/([^/]+)\/widgets\/([^/]+)\.(?:tsx|ts)$/;
const SAFE_SLUG_RE = /^[a-z0-9-]+$/;
const SAFE_WIDGET_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

function slugFromManifestPath(key: string): string | null {
  const match = MANIFEST_PATH_RE.exec(key);
  return match?.[1] ?? null;
}

function widgetInfoFromPath(
  key: string,
): { slug: string; chapterId?: string; fileStem: string } | null {
  const chapterMatch = CHAPTER_WIDGET_PATH_RE.exec(key);
  if (chapterMatch?.[1] && chapterMatch[2] && chapterMatch[3]) {
    return {
      slug: chapterMatch[1],
      chapterId: chapterMatch[2],
      fileStem: chapterMatch[3],
    };
  }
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
 *
 * Book widgets resolve under `<slug>/chapters/<chapterId>/widgets/` instead.
 */
export function resolveWidgetModuleUrl(
  slug: string,
  widgetComponent: string,
  chapterId?: string,
): string | null {
  if (!SAFE_SLUG_RE.test(slug)) {
    throw new Error(`Unsafe course slug for widget import: "${slug}"`);
  }
  if (chapterId !== undefined && !SAFE_SLUG_RE.test(chapterId)) {
    throw new Error(`Unsafe chapter id for widget import: "${chapterId}"`);
  }
  if (!SAFE_WIDGET_NAME_RE.test(widgetComponent)) {
    throw new Error(
      `Unsafe widget component name for widget import: "${widgetComponent}"`,
    );
  }

  const base = chapterId ? `${slug}/chapters/${chapterId}` : slug;
  if (isDesktopRuntime()) {
    return `atelier://localhost/courses/${base}/widgets/${widgetComponent}.js`;
  }
  if (isStaticSiteMode()) {
    return `./courses/${base}/widgets/${widgetComponent}.js`;
  }
  return null;
}

export function listCompiledCourses(): CompiledCourseEntry[] {
  const entries: CompiledCourseEntry[] = [];
  for (const [key, raw] of Object.entries(visibleSource().manifests)) {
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
  for (const [key, raw] of Object.entries(visibleSource().manifests)) {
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

function formatZodIssues(
  issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string }>,
): string[] {
  return issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
}

function parseBookLookup(slug: string, raw: unknown): BookLookupResult {
  const parsed = BookBlueprintSchema.safeParse(raw);
  return parsed.success
    ? { status: "ready", slug, book: parsed.data }
    : { status: "invalid", slug, issues: formatZodIssues(parsed.error.issues) };
}

function parseChapterLookup(raw: unknown): ChapterLookupResult {
  const parsed = ChapterManifestSchema.safeParse(raw);
  return parsed.success
    ? { status: "ready", manifest: parsed.data }
    : { status: "invalid", issues: formatZodIssues(parsed.error.issues) };
}

function findChapterLoader(
  slug: string,
  chapterId: string,
): (() => Promise<unknown>) | undefined {
  const suffix = `courses/${slug}/chapters/${chapterId}/manifest.json`;
  return Object.entries(visibleSource().chapters ?? {}).find(([key]) =>
    key.endsWith(suffix),
  )?.[1];
}

export function getBook(slug: string): BookLookupResult {
  if (runtimeBooks.has(slug)) {
    return parseBookLookup(slug, runtimeBooks.get(slug));
  }
  for (const [key, raw] of Object.entries(visibleSource().books ?? {})) {
    if (BOOK_PATH_RE.exec(key)?.[1] === slug) return parseBookLookup(slug, raw);
  }
  return { status: "not-found", slug };
}

export function listBooks(): Array<{ slug: string; book: BookBlueprint }> {
  const slugs = new Set(runtimeBooks.keys());
  for (const key of Object.keys(visibleSource().books ?? {})) {
    const slug = BOOK_PATH_RE.exec(key)?.[1];
    if (slug) slugs.add(slug);
  }
  return [...slugs].flatMap((slug) => {
    const { book } = getBook(slug);
    return book ? [{ slug, book }] : [];
  });
}

/**
 * Bundled book.json files can lag behind disk, because a coding harness writes
 * the chapter manifest without necessarily updating the chapter status.
 */
async function reconcileBundledStatuses(book: BookBlueprint): Promise<BookBlueprint> {
  const slug = book.request.slug;
  const chapters = await Promise.all(
    book.chapters.map(async (chapter) => {
      const loader = findChapterLoader(slug, chapter.id);
      if (!loader) return { ...chapter, status: "planned" as const };
      if (chapter.status === "ready") return chapter;
      const lookup = parseChapterLookup(await loader());
      const covered =
        lookup.status === "ready" &&
        chapterCoversOutline(chapter, lookup.manifest.nodes);
      return { ...chapter, status: covered ? ("ready" as const) : ("planned" as const) };
    }),
  );
  return { ...book, chapters };
}

async function fetchStaticJson(path: string): Promise<unknown | null> {
  if (typeof fetch !== "function") return null;
  try {
    const res = await fetch(resolveStaticAssetUrl(path), { cache: "no-store" });
    return res?.ok ? ((await res.json()) as unknown) : null;
  } catch {
    return null;
  }
}

/** Resolves book.json from $APPDATA, a static export, or the Vite workspace. */
export async function loadBook(slug: string): Promise<BookLookupResult> {
  if (!SAFE_SLUG_RE.test(slug)) return { status: "not-found", slug };

  let raw: unknown = null;
  if (isDesktopRuntime()) {
    raw = await getDesktopCoursesAdapter()
      .readBook(slug)
      .catch(() => null);
  } else if (isStaticSiteMode()) {
    raw = await fetchStaticJson(`./courses/${slug}/book.json`);
  }
  if (raw != null) {
    runtimeBooks.set(slug, raw);
    return parseBookLookup(slug, raw);
  }

  const bundled = getBook(slug);
  if (bundled.book && !runtimeBooks.has(slug)) {
    return { ...bundled, book: await reconcileBundledStatuses(bundled.book) };
  }
  return bundled;
}

export async function loadBookChapter(
  slug: string,
  chapterId: string,
): Promise<ChapterLookupResult> {
  if (!SAFE_SLUG_RE.test(slug) || !SAFE_SLUG_RE.test(chapterId)) {
    return { status: "planned" };
  }

  let raw: unknown = null;
  if (isDesktopRuntime()) {
    raw = await getDesktopCoursesAdapter()
      .readChapter(slug, chapterId)
      .catch(() => null);
  } else if (isStaticSiteMode()) {
    raw = await fetchStaticJson(
      `./courses/${slug}/chapters/${chapterId}/manifest.json`,
    );
  }
  raw ??= (await findChapterLoader(slug, chapterId)?.()) ?? null;
  return raw == null ? { status: "planned" } : parseChapterLookup(raw);
}

export async function loadCourseWidget(
  slug: string,
  widgetComponent: string,
  chapterId?: string,
): Promise<CourseWidgetComponent | null> {
  const externalUrl = resolveWidgetModuleUrl(slug, widgetComponent, chapterId);
  if (externalUrl !== null) {
    const mod = await activeDynamicImporter(externalUrl);
    return extractWidgetComponent(mod, widgetComponent, true);
  }

  const courseLoaders: Array<{ fileStem: string; loader: WidgetModuleLoader }> = [];
  for (const [key, loader] of Object.entries(visibleSource().widgets)) {
    const info = widgetInfoFromPath(key);
    if (info && info.slug === slug && info.chapterId === chapterId) {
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
