import { invoke } from "@tauri-apps/api/core";
import { upgradeModeWeights, type CourseRequest } from "@atelier/schema";
import type { TauriInvokeFn } from "./compiler";
import { isDesktopRuntime } from "./runtime";

export interface DesktopCourseSummary {
  slug: string;
  hasRequest: boolean;
  hasManifest: boolean;
  hasBook?: boolean;
  widgetCount: number;
  topic?: string;
  preferredStudio?: string;
  updatedAt: string;
  request?: CourseRequest;
}

export interface DesktopCoursesAdapter {
  listCourses(): Promise<DesktopCourseSummary[]>;
  readManifest(slug: string): Promise<unknown | null>;
  /** Reads book.json with each chapter status reconciled against disk. */
  readBook(slug: string): Promise<unknown | null>;
  readChapter(slug: string, chapterId: string): Promise<unknown | null>;
}

export class TauriDesktopCoursesAdapter implements DesktopCoursesAdapter {
  private readonly invokeFn: TauriInvokeFn;

  constructor(invokeFn: TauriInvokeFn = invoke) {
    this.invokeFn = invokeFn;
  }

  /** The backend returns request.json as saved, so legacy mode names are upgraded here. */
  async listCourses(): Promise<DesktopCourseSummary[]> {
    const courses = await this.invokeFn<DesktopCourseSummary[]>("list_appdata_courses");
    return courses.map((course) =>
      course.request
        ? {
            ...course,
            request: {
              ...course.request,
              modeWeights: upgradeModeWeights(course.request.modeWeights),
            },
          }
        : course,
    );
  }

  readManifest(slug: string): Promise<unknown | null> {
    return this.invokeFn<unknown | null>("read_appdata_course_manifest", {
      slug,
    });
  }

  readBook(slug: string): Promise<unknown | null> {
    return this.invokeFn<unknown | null>("read_appdata_book", { slug });
  }

  readChapter(slug: string, chapterId: string): Promise<unknown | null> {
    return this.invokeFn<unknown | null>("read_appdata_chapter", {
      slug,
      chapterId,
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

  async readBook(_slug: string): Promise<unknown | null> {
    return null;
  }

  async readChapter(_slug: string, _chapterId: string): Promise<unknown | null> {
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
