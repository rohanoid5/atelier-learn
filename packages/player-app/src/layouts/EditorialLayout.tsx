import React, { useEffect, useState } from "react";
import { isEditableTarget } from "../design-system";
import { BookTree, bookNeighbors } from "./BookTree";
import type { BookNav, ShellLayoutProps, ShellNode } from "./types";

function EditorialArticle({
  node,
  heading: Heading = "h2",
  onFocusCapture,
}: {
  node: ShellNode;
  heading?: "h1" | "h2";
  onFocusCapture?: () => void;
}) {
  return (
    <article
      id={`editorial-${node.id}`}
      className="al-editorial__section"
      onFocusCapture={onFocusCapture}
    >
      <div className="al-editorial__column">
        <div className="al-editorial__section-meta">
          <span className="al-editorial__section-code">{node.code}</span>
          {node.dayIndex ? (
            <span className="al-tabular">DAY {node.dayIndex}</span>
          ) : null}
          <span className="al-tabular">{node.estimatedMinutes} MIN</span>
          {node.masteryStatus && node.masteryStatus !== "unstarted" ? (
            <span className="al-mastery-pill" data-status={node.masteryStatus}>
              {node.masteryStatus}
            </span>
          ) : null}
          {node.isPruned ? (
            <span className="al-shell-badge" data-status="pruned">
              OPTIONAL
            </span>
          ) : null}
          {node.tags.map((tag) => (
            <span key={tag} className="al-editorial__tag">
              {tag}
            </span>
          ))}
        </div>
        <Heading className="al-editorial__section-title">{node.title}</Heading>
        <p className="al-editorial__section-sub">{node.subtitle}</p>
        {!node.editorialFlow ? (
          <div className="al-editorial__prose">{node.narrative}</div>
        ) : null}
      </div>

      {node.editorialFlow ? (
        node.editorialFlow.map((segment) =>
          segment.kind === "narrative" ? (
            <div key={segment.key} className="al-editorial__column">
              <div className="al-editorial__prose">{segment.content}</div>
            </div>
          ) : (
            <div key={segment.key} className="al-editorial__stage-breakout">
              {segment.content}
            </div>
          ),
        )
      ) : node.stage ? (
        <div className="al-editorial__stage-breakout">{node.stage}</div>
      ) : null}
    </article>
  );
}

/** Books show one lesson per page, so a 40-lesson book never mounts 40 lessons. */
function EditorialBookLayout({
  courseTitle,
  timeBudgetLabel,
  nodes,
  activeNodeId,
  topSlot,
  footerSlot,
  book,
}: ShellLayoutProps & { book: BookNav }) {
  const [tocOpen, setTocOpen] = useState(
    () => typeof window === "undefined" || window.innerWidth >= 1280,
  );
  const node = nodes.find((n) => n.id === activeNodeId) ?? nodes[0];
  const { prev, next } = bookNeighbors(book);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      if (event.key !== "[" || isEditableTarget(event.target)) return;
      event.preventDefault();
      setTocOpen((open) => !open);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div
      className="al-editorial al-editorial--book"
      data-layout="editorial"
      data-toc-open={tocOpen ? "true" : "false"}
    >
      <aside data-tour="lesson-nav" className="al-editorial__sidebar" aria-label="Book contents">
        <div className="al-editorial__sidebar-head">
          <div>
            <div className="al-editorial__book-title">{courseTitle}</div>
            <div className="al-editorial__book-budget">{timeBudgetLabel}</div>
          </div>
          <button
            type="button"
            className="al-course-btn"
            aria-expanded={tocOpen}
            title="Toggle contents ( [ )"
            onClick={() => setTocOpen((open) => !open)}
          >
            {tocOpen ? "Hide" : "Contents"}
          </button>
        </div>
        {tocOpen ? <BookTree book={book} /> : null}
      </aside>

      <main className="al-editorial__page">
        {topSlot ? <div className="al-editorial__top-slot">{topSlot}</div> : null}
        {node ? <EditorialArticle key={node.id} node={node} heading="h1" /> : null}
        {footerSlot ? (
          <div className="al-editorial__column al-editorial__footer-slot">{footerSlot}</div>
        ) : null}
        <nav className="al-editorial__column al-book-pager" aria-label="Book pages">
          {prev ? (
            <button
              type="button"
              className="al-book-pager__btn"
              onClick={() => book.onOpen(prev.key)}
            >
              <span className="al-book-pager__dir">← Prev · {prev.code}</span>
              <span className="al-book-pager__title">{prev.title}</span>
            </button>
          ) : (
            <span />
          )}
          {next ? (
            <button
              type="button"
              className="al-book-pager__btn"
              data-dir="next"
              onClick={() => book.onOpen(next.key)}
            >
              <span className="al-book-pager__dir">Next · {next.code} →</span>
              <span className="al-book-pager__title">{next.title}</span>
            </button>
          ) : null}
        </nav>
      </main>
    </div>
  );
}

export function EditorialLayout(props: ShellLayoutProps) {
  return props.book ? (
    <EditorialBookLayout {...props} book={props.book} />
  ) : (
    <EditorialSprintLayout {...props} />
  );
}

function EditorialSprintLayout({
  courseTitle,
  courseSubtitle,
  timeBudgetLabel,
  nodes,
  activeNodeId,
  onSelectNode,
  topSlot,
  footerSlot,
}: ShellLayoutProps) {
  const totalMinutes = nodes.reduce((acc, node) => acc + node.estimatedMinutes, 0);

  return (
    <div className="al-editorial" data-layout="editorial">
      {topSlot ? (
        <div className="al-editorial__top-slot">{topSlot}</div>
      ) : null}

      <header className="al-editorial__masthead">
        <div className="al-editorial__column">
          <div className="al-editorial__kicker">
            <span>ATELIER LEARN · EDITORIAL LAB</span>
            <span className="al-tabular">
              {timeBudgetLabel} · {totalMinutes} MIN · {String(nodes.length).padStart(2, "0")} MODULES
            </span>
          </div>
          <h1 className="al-editorial__title">{courseTitle}</h1>
          <p className="al-editorial__subtitle">{courseSubtitle}</p>

          <nav data-tour="lesson-nav" className="al-editorial__toc" aria-label="Module index">
            {nodes.map((node) => {
              const active = node.id === activeNodeId;
              return (
                <a
                  key={node.id}
                  href={`#editorial-${node.id}`}
                  className="al-editorial__toc-item"
                  data-active={active ? "true" : "false"}
                  data-mastery={node.masteryStatus}
                  onClick={(event) => {
                    event.preventDefault();
                    onSelectNode(node.id);
                    const el = document.getElementById(`editorial-${node.id}`);
                    el?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                >
                  <span className="al-editorial__toc-code">{node.code}</span>
                  <span>{node.title}</span>
                  {node.masteryStatus === "mastered" ||
                  node.masteryStatus === "pre-mastered" ? (
                    <span className="al-shell-badge" data-status={node.masteryStatus}>
                      {node.masteryStatus === "pre-mastered" ? "PRE" : "✓"}
                    </span>
                  ) : null}
                  {node.isPruned ? (
                    <span className="al-shell-badge" data-status="pruned">
                      OPT
                    </span>
                  ) : null}
                  <span className="al-editorial__toc-min">{node.estimatedMinutes}m</span>
                </a>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="al-editorial__body">
        {nodes.map((node) => (
          <EditorialArticle
            key={node.id}
            node={node}
            onFocusCapture={() => {
              if (activeNodeId !== node.id) onSelectNode(node.id);
            }}
          />
        ))}

        {footerSlot ? (
          <div className="al-editorial__column al-editorial__footer-slot">
            {footerSlot}
          </div>
        ) : null}
      </main>
    </div>
  );
}
