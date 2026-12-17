import React, { useEffect, useState } from "react";
import { MODE_PRESETS } from "../intake/modes";
import { loadDraft, saveDraft } from "../intake/request";
import { STUDIO_META } from "../intake/studios";
import type { CourseSummary } from "../server/courseBridge";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; courses: CourseSummary[] }
  | { status: "error"; message: string };

export function HomePage({ navigate }: { navigate: (path: string) => void }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetch("/api/courses")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { courses: CourseSummary[] };
        if (!cancelled) setState({ status: "ready", courses: body.courses });
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: "error", message: "Course bridge unavailable — run `pnpm dev` to list courses." });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const startWithPreset = (presetId?: string) => {
    const preset = MODE_PRESETS.find((p) => p.id === presetId);
    if (preset) saveDraft({ ...loadDraft(), weights: { ...preset.weights } });
    navigate("/new");
  };

  const courses = state.status === "ready" ? state.courses : [];
  const isEmpty = state.status !== "loading" && courses.length === 0;

  return (
    <main className="al-home">
      <header className="al-intake__masthead">
        <span className="al-intake__kicker">Atelier Learn</span>
        <h1 className="al-intake__title">{isEmpty ? "Start your first study studio" : "Your courses"}</h1>
        {isEmpty ? (
          <p className="al-intake__lede">
            Pick a topic, a time budget and a learning mix. The intake writes a request the Curriculum Compiler turns
            into an interactive course grounded in your own sources.
          </p>
        ) : null}
      </header>

      {state.status === "loading" ? <p className="al-intake-hint">Loading courses…</p> : null}
      {state.status === "error" ? (
        <p className="al-intake-hint" data-tone="fail">
          {state.message}
        </p>
      ) : null}

      {courses.length > 0 ? (
        <ul className="al-home__list">
          {courses.map((c) => (
            <li key={c.slug} className="al-home__item">
              <span className="al-home__slug">{c.slug}</span>
              <span className="al-home__topic">{c.topic ?? "—"}</span>
              <span className="al-home__meta">
                {c.preferredStudio && c.preferredStudio in STUDIO_META
                  ? STUDIO_META[c.preferredStudio as keyof typeof STUDIO_META].label
                  : "Editorial Lab"}
              </span>
              <span className="al-intake-badge" data-tone={c.hasManifest ? "pass" : "pending"}>
                {c.hasManifest ? "Compiled" : "Awaiting compile"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <section className="al-home__cta" aria-labelledby="home-cta-h">
        <h2 id="home-cta-h" className="al-intake__h2">
          {isEmpty ? "Quick start from a learning mix" : "New study studio"}
        </h2>
        <div className="al-intake-presets">
          {MODE_PRESETS.map((p) => (
            <button key={p.id} type="button" className="al-intake-preset" onClick={() => startWithPreset(p.id)}>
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
            href="/kitchen-sink"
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
    </main>
  );
}
