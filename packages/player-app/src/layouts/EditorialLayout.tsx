import React from "react";
import type { ShellLayoutProps } from "./types";

export function EditorialLayout({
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

          <nav className="al-editorial__toc" aria-label="Module index">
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
          <article
            key={node.id}
            id={`editorial-${node.id}`}
            className="al-editorial__section"
            onFocusCapture={() => {
              if (activeNodeId !== node.id) onSelectNode(node.id);
            }}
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
              <h2 className="al-editorial__section-title">{node.title}</h2>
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
