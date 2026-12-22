import type { CourseManifest } from "@atelier/schema";
import {
  analyzeCourseFreshness,
  type CourseFreshnessReport,
  type LocalFileUpdate,
} from "../runtime/freshness";
import { isDesktopRuntime } from "./runtime";

export interface DuplicateCourseResult {
  slug: string;
  path: string;
}

export interface UploadLocalSourceResult {
  relativePath: string;
  bytesWritten: number;
}

export interface CourseLifecycleAdapter {
  checkLocalSourceUpdates(
    slug: string,
    compiledAt: string,
    localPaths: string[],
  ): Promise<LocalFileUpdate[]>;
  deleteCourse(slug: string): Promise<boolean>;
  duplicateCourse(
    sourceSlug: string,
    targetSlug: string,
    targetTopic?: string,
  ): Promise<DuplicateCourseResult>;
  uploadLocalSource(
    filename: string,
    content: string,
  ): Promise<UploadLocalSourceResult>;
}

const desktopLifecycleAdapter: CourseLifecycleAdapter = {
  async checkLocalSourceUpdates(slug, compiledAt, localPaths) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<LocalFileUpdate[]>("check_course_local_freshness", {
      slug,
      compiledAt,
      localPaths,
    });
  },
  async deleteCourse(slug) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<boolean>("delete_appdata_course", { slug });
  },
  async duplicateCourse(sourceSlug, targetSlug, targetTopic) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<DuplicateCourseResult>("duplicate_appdata_course", {
      sourceSlug,
      targetSlug,
      targetTopic: targetTopic ?? null,
    });
  },
  async uploadLocalSource(filename, content) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<UploadLocalSourceResult>("save_local_source_file", {
      filename,
      content,
    });
  },
};

const webLifecycleAdapter: CourseLifecycleAdapter = {
  async checkLocalSourceUpdates(slug, compiledAt, localPaths) {
    const res = await fetch("/api/courses/freshness", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, compiledAt, localPaths }),
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { localFileUpdates?: LocalFileUpdate[] };
    return body.localFileUpdates ?? [];
  },
  async deleteCourse(slug) {
    const res = await fetch(
      `/api/courses?slug=${encodeURIComponent(slug)}`,
      { method: "DELETE" },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? `Delete failed (HTTP ${res.status})`);
    }
    const body = (await res.json()) as { deleted?: boolean };
    return Boolean(body.deleted);
  },
  async duplicateCourse(sourceSlug, targetSlug, targetTopic) {
    const res = await fetch("/api/courses/duplicate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceSlug, targetSlug, targetTopic }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      slug?: string;
      path?: string;
      error?: string;
    };
    if (!res.ok || !body.slug || !body.path) {
      throw new Error(body.error ?? `Duplicate failed (HTTP ${res.status})`);
    }
    return { slug: body.slug, path: body.path };
  },
  async uploadLocalSource(filename, content) {
    const res = await fetch("/api/local-sources/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename, content }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      relativePath?: string;
      bytesWritten?: number;
      error?: string;
    };
    if (!res.ok || !body.relativePath) {
      throw new Error(body.error ?? `Upload failed (HTTP ${res.status})`);
    }
    return {
      relativePath: body.relativePath,
      bytesWritten: body.bytesWritten ?? content.length,
    };
  },
};

let overrideLifecycle: CourseLifecycleAdapter | null = null;

export function setCourseLifecycleAdapterForTest(
  adapter: CourseLifecycleAdapter | null,
): void {
  overrideLifecycle = adapter;
}

export function getCourseLifecycleAdapter(): CourseLifecycleAdapter {
  if (overrideLifecycle) return overrideLifecycle;
  return isDesktopRuntime() ? desktopLifecycleAdapter : webLifecycleAdapter;
}

export async function runCourseFreshnessCheck(
  manifest: CourseManifest,
): Promise<CourseFreshnessReport> {
  const localPaths = manifest.request.sources.localPaths ?? [];
  let localUpdates: LocalFileUpdate[] = [];
  if (localPaths.length > 0) {
    localUpdates = await getCourseLifecycleAdapter()
      .checkLocalSourceUpdates(
        manifest.request.slug,
        manifest.compiledAt,
        localPaths,
      )
      .catch(() => []);
  }
  return analyzeCourseFreshness(manifest, localUpdates);
}
