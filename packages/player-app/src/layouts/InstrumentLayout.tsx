import React, { useEffect, useMemo, useRef, useState } from "react";
import { isEditableTarget } from "../design-system";
import type { ShellLayoutProps } from "./types";

export function InstrumentLayout({
  courseTitle,
  courseSubtitle,
  timeBudgetLabel,
  nodes,
  activeNodeId,
  onSelectNode,
  topSlot,
  footerSlot,
}: ShellLayoutProps) {
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState("");
  const paletteInputRef = useRef<HTMLInputElement>(null);

  const activeIndex = Math.max(
    0,
    nodes.findIndex((node) => node.id === activeNodeId),
  );
  const activeNode = nodes[activeIndex] ?? nodes[0];

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.code.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [nodes, query]);

  useEffect(() => {
    if (paletteOpen) {
      setQuery("");
      requestAnimationFrame(() => paletteInputRef.current?.focus());
    }
  }, [paletteOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (paletteOpen && event.key === "Escape") {
        event.preventDefault();
        setPaletteOpen(false);
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      if (isEditableTarget(event.target)) return;

      if (event.key === "j" || event.key === "J") {
        event.preventDefault();
        const next = nodes[Math.min(nodes.length - 1, activeIndex + 1)];
        if (next) onSelectNode(next.id);
      } else if (event.key === "k" || event.key === "K") {
        event.preventDefault();
        const prev = nodes[Math.max(0, activeIndex - 1)];
        if (prev) onSelectNode(prev.id);
      } else if (event.key === "[") {
        event.preventDefault();
        setRailCollapsed((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeIndex, nodes, onSelectNode, paletteOpen]);

  if (!activeNode) return null;

  const canPrev = activeIndex > 0;
  const canNext = activeIndex < nodes.length - 1;

  return (
    <div
      className="al-instrument"
      data-layout="instrument"
      data-rail-collapsed={railCollapsed ? "true" : "false"}
    >
      {/* Collapsible 240px Left Command Rail */}
      <aside
        className="al-instrument__rail"
        aria-label="Course command rail"
        aria-hidden={railCollapsed}
      >
        <div className="al-instrument__rail-head">
          <div className="al-instrument__brand">ATELIER // INSTRUMENT</div>
          <div className="al-instrument__course-name">{courseTitle}</div>
          <div className="al-instrument__budget">{timeBudgetLabel}</div>
        </div>

        <div className="al-instrument__rail-search">
          <button
            type="button"
            className="al-instrument__palette-btn"
            onClick={() => setPaletteOpen(true)}
          >
            <span>Jump to node…</span>
            <kbd className="al-instrument__kbd">⌘K</kbd>
          </button>
        </div>

        <nav className="al-instrument__nav" aria-label="Concept nodes">
          {nodes.map((node, idx) => {
            const active = node.id === activeNode.id;
            return (
              <button
                key={node.id}
                type="button"
                className="al-instrument__nav-item"
                data-active={active ? "true" : "false"}
                aria-current={active ? "step" : undefined}
                onClick={() => onSelectNode(node.id)}
              >
                <span className="al-instrument__nav-idx">
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <span className="al-instrument__nav-text">
                  <span className="al-instrument__nav-title">{node.title}</span>
                  <span className="al-instrument__nav-meta">
                    {node.code} · {node.estimatedMinutes}m
                    {node.masteryStatus === "pre-mastered"
                      ? " · PRE-MASTERED"
                      : node.masteryStatus === "mastered"
                        ? " · MASTERED"
                        : ""}
                    {node.isPruned ? " · OPT" : ""}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="al-instrument__rail-foot">
          <span>
            <kbd className="al-instrument__kbd">J</kbd> /{" "}
            <kbd className="al-instrument__kbd">K</kbd> Step
          </span>
          <span>
            <kbd className="al-instrument__kbd">[</kbd> Rail
          </span>
        </div>
      </aside>

      {/* Main Workbench Area */}
      <div className="al-instrument__main">
        <header className="al-instrument__topbar">
          <div className="al-instrument__topbar-left">
            <button
              type="button"
              className="al-instrument__tool-btn"
              aria-expanded={!railCollapsed}
              aria-label={railCollapsed ? "Expand left rail" : "Collapse left rail"}
              onClick={() => setRailCollapsed((prev) => !prev)}
            >
              {railCollapsed ? "Rail +" : "Rail −"}
            </button>
            <div className="al-instrument__crumb">
              <span className="al-instrument__crumb-code">{activeNode.code}</span>
              <span className="al-instrument__crumb-title">{activeNode.title}</span>
              <span className="al-instrument__crumb-pos">
                {String(activeIndex + 1).padStart(2, "0")}/
                {String(nodes.length).padStart(2, "0")}
              </span>
            </div>
          </div>

          <div className="al-instrument__topbar-right">
            <button
              type="button"
              className="al-instrument__tool-btn"
              disabled={!canPrev}
              onClick={() => {
                const prev = nodes[activeIndex - 1];
                if (prev) onSelectNode(prev.id);
              }}
            >
              Prev <kbd className="al-instrument__kbd">K</kbd>
            </button>
            <button
              type="button"
              className="al-instrument__tool-btn"
              disabled={!canNext}
              onClick={() => {
                const next = nodes[activeIndex + 1];
                if (next) onSelectNode(next.id);
              }}
            >
              Next <kbd className="al-instrument__kbd">J</kbd>
            </button>
          </div>
        </header>

        {topSlot ? (
          <div className="al-instrument__top-slot">{topSlot}</div>
        ) : null}

        {/* 2-Pane High-Density Workbench */}
        <main className="al-instrument__panes" data-has-stage={activeNode.stage ? "true" : "false"}>
          <section className="al-instrument__pane al-instrument__pane--narrative">
            <div className="al-instrument__pane-head">
              <span>SPECIFICATION &amp; PROSE</span>
              <span className="al-tabular">
                {activeNode.dayIndex ? `DAY ${activeNode.dayIndex} · ` : ""}
                {activeNode.estimatedMinutes} MIN
              </span>
            </div>
            <div className="al-instrument__pane-body">
              <h1 className="al-instrument__node-title">{activeNode.title}</h1>
              <p className="al-instrument__node-sub">{activeNode.subtitle}</p>
              <div className="al-instrument__tags">
                {activeNode.masteryStatus &&
                activeNode.masteryStatus !== "unstarted" ? (
                  <span
                    className="al-mastery-pill"
                    data-status={activeNode.masteryStatus}
                  >
                    {activeNode.masteryStatus}
                  </span>
                ) : null}
                {activeNode.isPruned ? (
                  <span className="al-shell-badge" data-status="pruned">
                    OPTIONAL
                  </span>
                ) : null}
                {activeNode.tags.map((tag) => (
                  <span key={tag} className="al-instrument__tag">
                    {tag}
                  </span>
                ))}
              </div>
              <div className="al-instrument__prose">{activeNode.narrative}</div>
              {footerSlot ? (
                <div className="al-instrument__footer-slot">{footerSlot}</div>
              ) : null}
            </div>
          </section>

          <section className="al-instrument__pane al-instrument__pane--stage">
            <div className="al-instrument__pane-head">
              <span>LIVE INSTRUMENT STAGE</span>
              <span className="al-tabular">{activeNode.code}</span>
            </div>
            <div className="al-instrument__pane-body">
              {activeNode.stage ? (
                activeNode.stage
              ) : (
                <div className="al-instrument__empty-stage">
                  <div className="al-instrument__empty-kicker">TELEMETRY SUMMARY</div>
                  <p className="al-instrument__empty-copy">{courseSubtitle}</p>
                  <p className="al-instrument__empty-copy">
                    Complete the active recall check in the specification pane, then press{" "}
                    <kbd className="al-instrument__kbd">J</kbd> to step to the next module.
                  </p>
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      {/* Cmd+K Quick Jump Palette */}
      {paletteOpen ? (
        <div
          className="al-palette-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Quick jump command palette"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPaletteOpen(false);
          }}
        >
          <div className="al-palette">
            <input
              ref={paletteInputRef}
              type="text"
              className="al-palette__input"
              placeholder="Jump to concept node (code, title, tag)…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filteredNodes[0]) {
                  e.preventDefault();
                  onSelectNode(filteredNodes[0].id);
                  setPaletteOpen(false);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setPaletteOpen(false);
                }
              }}
            />
            <div className="al-palette__list">
              {filteredNodes.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  className="al-palette__item"
                  data-active={node.id === activeNode.id ? "true" : "false"}
                  onClick={() => {
                    onSelectNode(node.id);
                    setPaletteOpen(false);
                  }}
                >
                  <span className="al-palette__code">{node.code}</span>
                  <span className="al-palette__title">{node.title}</span>
                  <span className="al-palette__min">{node.estimatedMinutes}m</span>
                </button>
              ))}
              {filteredNodes.length === 0 ? (
                <div className="al-palette__empty">No matching nodes</div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
