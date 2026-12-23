import { useEffect, useState } from "react";
import type { BookBlueprint } from "@atelier/schema";
import { getStorageAdapter, isDesktopRuntime, isStaticSiteMode } from "../../platform";
import { useCompileManager } from "../../runtime/compileManager";
import {
  getBook,
  getCompiledCourse,
  loadBook,
  useRegistryVersion,
} from "../../runtime/courseRegistry";
import {
  createEmptyCourseState,
  type PersistedCourseState,
} from "../../runtime/persistence";

export type BookPageLookup =
  | { status: "loading" }
  | { status: "not-found" }
  | { status: "invalid"; issues: string[] }
  | {
      status: "ready";
      book: BookBlueprint;
      /** Learner state at open time, for resuming where they left off. */
      initialState: PersistedCourseState;
      reload: () => void;
    };

function initialLookup(slug: string): BookPageLookup {
  if (getBook(slug).status !== "not-found") return { status: "loading" };
  const mayExistElsewhere = isDesktopRuntime() || isStaticSiteMode();
  return mayExistElsewhere && getCompiledCourse(slug).status === "not-found"
    ? { status: "loading" }
    : { status: "not-found" };
}

/** Resolves a book, and re-reads it when a compile finishes or its files change. */
export function useBook(slug: string): BookPageLookup {
  const [lookup, setLookup] = useState<{ slug: string; value: BookPageLookup }>(() => ({
    slug,
    value: initialLookup(slug),
  }));
  const [reloadTick, setReloadTick] = useState(0);
  const { completedVersion } = useCompileManager();
  const registryVersion = useRegistryVersion();

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      loadBook(slug),
      getStorageAdapter()
        .loadCourseState(slug)
        .catch(() => null),
    ]).then(([result, state]) => {
      if (cancelled) return;
      setLookup({
        slug,
        value:
          result.status === "ready" && result.book
            ? {
                status: "ready",
                book: result.book,
                initialState: state ?? createEmptyCourseState(slug),
                reload: () => setReloadTick((tick) => tick + 1),
              }
            : result.status === "invalid"
              ? { status: "invalid", issues: result.issues ?? [] }
              : { status: "not-found" },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [completedVersion, registryVersion, reloadTick, slug]);

  return lookup.slug === slug ? lookup.value : initialLookup(slug);
}
