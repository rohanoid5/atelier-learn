import type React from "react";
import { CourseManifestSchema, type CourseManifest } from "@atelier/schema";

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

const rawManifestModules = import.meta.glob<unknown>(
  "../../../../courses/*/manifest.json",
  { eager: true, import: "default" },
);

const rawWidgetModules = import.meta.glob<Record<string, unknown>>(
  "../../../../courses/*/widgets/*.tsx",
);

const rawWidgetIndexModules = import.meta.glob<Record<string, unknown>>(
  "../../../../courses/*/widgets/index.ts",
);

const defaultRegistrySource: CourseRegistrySource = {
  manifests: rawManifestModules,
  widgets: {
    ...rawWidgetIndexModules,
    ...rawWidgetModules,
  },
};

let activeSource: CourseRegistrySource = defaultRegistrySource;

/** Allows tests to inject deterministic manifests and widget loaders without writing to courses/. */
export function setCourseRegistrySource(source: CourseRegistrySource | null): void {
  activeSource = source ?? defaultRegistrySource;
}

const MANIFEST_PATH_RE = /courses\/([^/]+)\/manifest\.json$/;
const WIDGET_PATH_RE = /courses\/([^/]+)\/widgets\/([^/]+)\.(?:tsx|ts)$/;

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

export function getCompiledCourse(slug: string): CourseLookupResult {
  for (const [key, raw] of Object.entries(activeSource.manifests)) {
    const entrySlug = slugFromManifestPath(key);
    if (entrySlug !== slug) continue;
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
  return { status: "not-found", slug };
}

export async function loadCourseWidget(
  slug: string,
  widgetComponent: string,
): Promise<CourseWidgetComponent | null> {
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
    const named = mod[widgetComponent];
    if (isRenderableComponent(named)) {
      return named;
    }
    if (fileStem === widgetComponent && isRenderableComponent(mod.default)) {
      return mod.default;
    }
  }

  return null;
}
