import { useEffect, useRef, useState } from "react";
import { useDesignSystem } from "../../design-system";
import { getCurrentSearchParams, updateCurrentSearchParams } from "../../platform/router";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import { readBookmark, saveSession, type Bookmark } from "../../runtime/studySession";

export function useReadingPosition(enabled: boolean) {
  const { design } = useDesignSystem();
  const {
    manifest, hydrated, activeNodeId, chapterId, activeDayFilter, setActiveNodeId,
  } = useCourseRuntime();
  const slug = manifest.request.slug;
  const [error, setError] = useState(false);
  const restored = useRef(false);

  useEffect(() => {
    if (!enabled || !hydrated || !activeNodeId || getCurrentSearchParams().has("review")) return;
    const saved = readBookmark(slug);
    const resume = !restored.current && saved?.nodeId === activeNodeId && saved.design === design;
    restored.current = true;
    const editorial = design === "editorial";
    const spatial = design === "spatial";
    const article = editorial ? document.getElementById(`editorial-${activeNodeId}`) : null;
    const sheet = () => document.querySelector<HTMLElement>(".al-spatial__sheet-scroll");
    let pending: Bookmark | null = null;
    let timer: number | undefined;

    const flush = () => {
      window.clearTimeout(timer);
      if (!pending) return;
      setError(!saveSession(slug, pending));
      pending = null;
    };
    const remember = (nodeId: string, offset: number) => {
      pending = { nodeId, design, offset, savedAt: Date.now() };
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 150);
    };
    const onScroll = (event: Event) => {
      if (spatial) {
        const target = sheet();
        if (target && event.target === target) remember(activeNodeId, target.scrollTop);
        return;
      }
      if (event.target !== document) return;
      // A Sprint renders multiple articles in one document. Anchor offsets to
      // the article, since the day filter can remove earlier lessons on resume.
      if (editorial && !chapterId) {
        const articles = document.querySelectorAll<HTMLElement>(".al-editorial__section");
        let current = articles[0];
        for (const entry of articles) {
          if (entry.getBoundingClientRect().top > 120) break;
          current = entry;
        }
        if (current) {
          const id = current.id.slice("editorial-".length);
          remember(id, -current.getBoundingClientRect().top);
          if (id !== activeNodeId) setActiveNodeId(id);
          return;
        }
      }
      remember(activeNodeId, article ? -article.getBoundingClientRect().top : window.scrollY);
    };

    if (!chapterId) {
      updateCurrentSearchParams((params) => {
        params.set("node", activeNodeId);
        if (activeDayFilter) params.set("day", String(activeDayFilter));
        else params.delete("day");
      });
    }
    const restore = () => {
      if (spatial) {
        const target = sheet();
        if (target) target.scrollTop = resume ? saved.offset : 0;
      } else if (resume) {
        const origin = article ? article.getBoundingClientRect().top + window.scrollY : 0;
        window.scrollTo(0, Math.max(0, origin + saved.offset));
      } else if (article && !chapterId && saved?.nodeId !== activeNodeId && window.scrollY === 0 &&
        article.previousElementSibling) {
        article.scrollIntoView?.({ block: "start" });
      }
    };
    restore();
    // A lazy simulation can change both the available scroll range and the
    // position of later articles. Reapply once it has replaced its placeholder.
    const workspace = document.querySelector(".al-course-workspace__main");
    const observer = new MutationObserver(() => {
      if (workspace?.querySelector(".al-widget-loading")) return;
      observer.disconnect();
      restore();
    });
    const stopRestoring = () => observer.disconnect();
    if (resume && workspace?.querySelector(".al-widget-loading")) {
      observer.observe(workspace, { childList: true, subtree: true });
      window.addEventListener("wheel", stopRestoring, { once: true });
      window.addEventListener("pointerdown", stopRestoring, { once: true });
      window.addEventListener("keydown", stopRestoring, { once: true });
    }
    const offset = spatial ? 0 : article ? -article.getBoundingClientRect().top : window.scrollY;
    remember(activeNodeId, resume ? saved.offset : offset);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("pagehide", flush);
    return () => {
      stopRestoring();
      window.removeEventListener("wheel", stopRestoring);
      window.removeEventListener("pointerdown", stopRestoring);
      window.removeEventListener("keydown", stopRestoring);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [enabled, hydrated, slug, design, chapterId, activeNodeId, activeDayFilter, setActiveNodeId]);

  return error;
}
