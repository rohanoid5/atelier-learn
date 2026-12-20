import { invoke } from "@tauri-apps/api/core";
import type { CourseRequest } from "@atelier/schema";
import type { TauriInvokeFn } from "./compiler";
import { isDesktopRuntime } from "./runtime";

export interface DesktopCourseSummary {
  slug: string;
  hasRequest: boolean;
  hasManifest: boolean;
  widgetCount: number;
  topic?: string;
  preferredStudio?: string;
  updatedAt: string;
  request?: CourseRequest;
}

export interface DesktopCoursesAdapter {
  listCourses(): Promise<DesktopCourseSummary[]>;
  readManifest(slug: string): Promise<unknown | null>;
}

export class TauriDesktopCoursesAdapter implements DesktopCoursesAdapter {
  private readonly invokeFn: TauriInvokeFn;

  constructor(invokeFn: TauriInvokeFn = invoke) {
    this.invokeFn = invokeFn;
  }

  listCourses(): Promise<DesktopCourseSummary[]> {
    return this.invokeFn<DesktopCourseSummary[]>("list_appdata_courses");
  }

  readManifest(slug: string): Promise<unknown | null> {
    return this.invokeFn<unknown | null>("read_appdata_course_manifest", {
      slug,
    });
  }
}

class NoopDesktopCoursesAdapter implements DesktopCoursesAdapter {
  async listCourses(): Promise<DesktopCourseSummary[]> {
    return [];
  }

  async readManifest(_slug: string): Promise<unknown | null> {
    return null;
  }
}

const tauriDesktopCourses = new TauriDesktopCoursesAdapter();
const noopDesktopCourses = new NoopDesktopCoursesAdapter();
let overrideAdapter: DesktopCoursesAdapter | null = null;

export function setDesktopCoursesAdapterForTest(
  adapter: DesktopCoursesAdapter | null,
): void {
  overrideAdapter = adapter;
}

export function getDesktopCoursesAdapter(): DesktopCoursesAdapter {
  if (overrideAdapter) {
    return overrideAdapter;
  }
  return isDesktopRuntime() ? tauriDesktopCourses : noopDesktopCourses;
}
