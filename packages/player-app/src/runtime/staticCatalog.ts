import type {
  CourseFormat,
  CourseRequest,
  DesignStudio,
  LearningMode,
} from "@atelier/schema";

export interface StaticCatalogCourse {
  slug: string;
  format?: CourseFormat;
  title: string;
  goal: CourseRequest["goal"];
  priorKnowledge: CourseRequest["priorKnowledge"];
  totalMinutes: number;
  budgetMinutes: number;
  days: number;
  minutesPerDay: number;
  nodeCount: number;
  totalNodeCount: number;
  preferredStudio: DesignStudio;
  allowDynamicStudioSwitch: boolean;
  modeWeights: Partial<Record<LearningMode, number>>;
  compiledAt: string;
  widgetCount: number;
  chapterCount?: number;
  compiledChapterCount?: number;
  projectCount?: number;
}

export interface StaticCatalog {
  version: "1.0";
  generatedAt: string;
  siteTitle: string;
  defaultStudio?: DesignStudio;
  courses: StaticCatalogCourse[];
}

export type StaticCatalogLoader = () => Promise<StaticCatalog | null>;

let cachedCatalog: StaticCatalog | null = null;
let catalogResolved = false;
let testCatalogLoader: StaticCatalogLoader | null = null;

export function setStaticCatalogLoaderForTest(
  loader: StaticCatalogLoader | null,
): void {
  testCatalogLoader = loader;
  cachedCatalog = null;
  catalogResolved = false;
}

export function resetStaticCatalogCache(): void {
  cachedCatalog = null;
  catalogResolved = false;
}

export function getCachedStaticCatalog(): StaticCatalog | null {
  return cachedCatalog;
}

export function resolveStaticAssetUrl(relativePath: string): string {
  if (
    relativePath.startsWith("./") &&
    typeof document !== "undefined" &&
    document.baseURI
  ) {
    return new URL(relativePath, document.baseURI).href;
  }
  return relativePath;
}

function isValidCatalog(raw: unknown): raw is StaticCatalog {
  if (!raw || typeof raw !== "object") return false;
  const candidate = raw as Partial<StaticCatalog>;
  return (
    candidate.version === "1.0" &&
    typeof candidate.siteTitle === "string" &&
    Array.isArray(candidate.courses)
  );
}

async function fetchStaticCatalogFromDisk(): Promise<StaticCatalog | null> {
  if (typeof fetch !== "function") return null;
  try {
    const res = await fetch(resolveStaticAssetUrl("./courses/catalog.json"), {
      cache: "no-store",
    });
    if (!res || !res.ok) return null;
    const json: unknown = await res.json();
    return isValidCatalog(json) ? json : null;
  } catch {
    return null;
  }
}

export async function loadStaticCatalog(): Promise<StaticCatalog | null> {
  if (catalogResolved) {
    return cachedCatalog;
  }
  const loader = testCatalogLoader ?? fetchStaticCatalogFromDisk;
  const result = await loader();
  cachedCatalog = result;
  catalogResolved = true;
  return result;
}
