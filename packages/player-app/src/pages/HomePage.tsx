import React, { useEffect, useMemo, useState } from "react";
import { MODE_PRESETS } from "../intake/modes";
import { loadDraft, saveDraft } from "../intake/request";
import { STUDIO_META } from "../intake/studios";
import {
  formatRouteHref,
  getStorageAdapter,
  isAuthoringEnabled,
  isDesktopRuntime,
  isStaticSiteMode,
} from "../platform";
import { listCompiledCourses } from "../runtime/courseRegistry";
import type { CourseSummary } from "../server/courseBridge";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; courses: CourseSummary[] }
  | { status: "error"; message: string };

export function HomePage({ navigate }: { navigate: (path: string) => void }) {
  const staticSite = isStaticSiteMode();
  const authoringEnabled = isAuthoringEnabled();
  const desktopRuntime = isDesktopRuntime();
  const [state, setState] = useState<LoadState>(() =>
    staticSite ? { status: "ready", courses: [] } : { status: "loading" },
  );

  useEffect(() => {
    let cancelled = false;

    if (staticSite) {
      setState({ status: "ready", courses: [] });
      return () => {
        cancelled = true;
      };
    }

    if (desktopRuntime) {
      void getStorageAdapter()
        .listCourseCatalog()
        .then((catalog) => {
          if (cancelled) return;
          setState({
            status: "ready",
            courses: catalog.map((item) => ({
              slug: item.slug,
              hasRequest: item.hasRequest,
              hasManifest: item.hasManifest,
              topic: item.topic,
              preferredStudio: item.preferredStudio,
              updatedAt: item.updatedAt,
            })),
          });
        })
        .catch(() => {
          if (!cancelled) {
            setState({ status: "ready", courses: [] });
          }
        });
      return () => {
        cancelled = true;
      };
    }

    fetch("/api/courses")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { courses: CourseSummary[] };
        if (!cancelled) setState({ status: "ready", courses: body.courses });
      })
      .catch(() => {
        if (!cancelled) {
          setState({
            status: "error",
            message:
              "Course bridge unavailable — run `pnpm dev` to list courses.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desktopRuntime, staticSite]);

  const startWithPreset = (presetId?: string) => {
    const preset = MODE_PRESETS.find((p) => p.id === presetId);
    if (preset) saveDraft({ ...loadDraft(), weights: { ...preset.weights } });
    navigate("/new");
  };

  const courses = useMemo(() => {
    const bySlug = new Map<string, CourseSummary>();
    for (const entry of listCompiledCourses()) {
      bySlug.set(entry.slug, {
        slug: entry.slug,
        hasRequest: true,
        hasManifest: true,
        topic: entry.manifest.request.topic,
        preferredStudio: entry.manifest.request.preferredStudio,
        updatedAt: entry.manifest.compiledAt,
      });
    }
    if (state.status === "ready") {
      for (const summary of state.courses) {
        const existing = bySlug.get(summary.slug);
        bySlug.set(summary.slug, {
          ...summary,
          hasManifest: summary.hasManifest || Boolean(existing?.hasManifest),
          topic: summary.topic ?? existing?.topic,
          preferredStudio: summary.preferredStudio ?? existing?.preferredStudio,
        });
      }
    }
    return [...bySlug.values()].sort((a, b) =>
      (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
    );
  }, [state]);

  const isEmpty = state.status !== "loading" && courses.length === 0;

  return (
    <main className="al-home">
      <header className="al-intake__masthead">
        <span className="al-intake__kicker">
          {staticSite ? "Atelier Learn · Static Player" : "Atelier Learn"}
        </span>
        <h1 className="al-intake__title">
          {isEmpty
            ? staticSite
              ? "No compiled courses bundled"
              : "Start your first study studio"
            : "Your courses"}
        </h1>
        {isEmpty ? (
          <p className="al-intake__lede">
            {staticSite
              ? "This read-only static export contains no compiled course manifests yet."
              : "Pick a topic, a time budget and a learning mix. The intake writes a request the Curriculum Compiler turns into an interactive course grounded in your own sources."}
          </p>
        ) : null}
      </header>

      {state.status === "loading" && courses.length === 0 ? (
        <p className="al-intake-hint">Loading courses…</p>
      ) : null}
      {state.status === "error" && courses.length === 0 ? (
        <p className="al-intake-hint" data-tone="fail">
          {state.message}
        </p>
      ) : null}

      {courses.length > 0 ? (
        <ul className="al-home__list">
          {courses.map((c) => (
            <li key={c.slug} className="al-home__item">
              {c.hasManifest ? (
                <a
                  href={formatRouteHref(`/course/${c.slug}`)}
                  className="al-home__slug al-home__link"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/course/${c.slug}`);
                  }}
                >
                  {c.slug}
                </a>
              ) : (
                <span className="al-home__slug">{c.slug}</span>
              )}
              <span className="al-home__topic">{c.topic ?? "—"}</span>
              <span className="al-home__meta">
                {c.preferredStudio && c.preferredStudio in STUDIO_META
                  ? STUDIO_META[c.preferredStudio as keyof typeof STUDIO_META].label
                  : "Editorial Lab"}
              </span>
              {c.hasManifest ? (
                <a
                  href={formatRouteHref(`/course/${c.slug}`)}
                  className="al-intake-badge al-home__open"
                  data-tone="pass"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/course/${c.slug}`);
                  }}
                >
                  Open studio →
                </a>
              ) : (
                <span className="al-intake-badge" data-tone="pending">
                  Awaiting compile
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {authoringEnabled ? (
        <section className="al-home__cta" aria-labelledby="home-cta-h">
          <h2 id="home-cta-h" className="al-intake__h2">
            {isEmpty ? "Quick start from a learning mix" : "New study studio"}
          </h2>
          <div className="al-intake-presets">
            {MODE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="al-intake-preset"
                onClick={() => startWithPreset(p.id)}
              >
                <span className="al-intake-preset__label">{p.label}</span>
                <span className="al-intake-preset__blurb">{p.blurb}</span>
              </button>
            ))}
          </div>
          <div className="al-intake-actions">
            <button
              type="button"
              className="al-intake-btn"
              data-variant="primary"
              onClick={() => navigate("/new")}
            >
              Configure a custom course
            </button>
            <a
              href={formatRouteHref("/settings")}
              className="al-intake-btn"
              data-variant="ghost"
              onClick={(e) => {
                e.preventDefault();
                navigate("/settings");
              }}
            >
              MCP settings
            </a>
            <a
              href={formatRouteHref("/kitchen-sink")}
              className="al-intake-btn"
              data-variant="ghost"
              onClick={(e) => {
                e.preventDefault();
                navigate("/kitchen-sink");
              }}
            >
              Primitives kitchen sink
            </a>
          </div>
        </section>
      ) : null}
    </main>
  );
}
