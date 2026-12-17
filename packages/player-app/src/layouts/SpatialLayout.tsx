import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ShellLayoutProps } from "./types";

const NODE_WIDTH = 276;
const NODE_HEIGHT = 128;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.6;

export function SpatialLayout({
  courseTitle,
  courseSubtitle,
  timeBudgetLabel,
  nodes,
  activeNodeId,
  onSelectNode,
  topSlot,
  footerSlot,
}: ShellLayoutProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(activeNodeId);
  const prevActiveNodeRef = useRef(activeNodeId);
  const [transform, setTransform] = useState({ x: 140, y: 24, scale: 0.92 });
  const [isPanning, setIsPanning] = useState(false);

  useEffect(() => {
    if (prevActiveNodeRef.current !== activeNodeId) {
      prevActiveNodeRef.current = activeNodeId;
      setExpandedNodeId(activeNodeId);
    }
  }, [activeNodeId]);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const nodeMap = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );

  const edges = useMemo(() => {
    const out: Array<{
      id: string;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      active: boolean;
    }> = [];

    for (const node of nodes) {
      for (const prereqId of node.prerequisites) {
        const prereq = nodeMap.get(prereqId);
        if (!prereq) continue;
        out.push({
          id: `${prereq.id}->${node.id}`,
          fromX: prereq.position.x + NODE_WIDTH,
          fromY: prereq.position.y + NODE_HEIGHT / 2,
          toX: node.position.x,
          toY: node.position.y + NODE_HEIGHT / 2,
          active:
            node.id === activeNodeId ||
            prereq.id === activeNodeId ||
            node.id === expandedNodeId,
        });
      }
    }
    return out;
  }, [activeNodeId, expandedNodeId, nodeMap, nodes]);

  const getSafeTop = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return 188;
    const viewportTop = el.getBoundingClientRect().top;
    let maxBottom = 88;
    const overlays = el.querySelectorAll(".al-spatial__header, .al-spatial__top-slot");
    overlays.forEach((overlay) => {
      const rect = overlay.getBoundingClientRect();
      if (rect.height > 0) {
        maxBottom = Math.max(maxBottom, rect.bottom - viewportTop);
      }
    });
    return Math.max(96, Math.ceil(maxBottom + 14));
  }, []);

  const fitCanvas = useCallback(() => {
    const el = viewportRef.current;
    const safeTop = getSafeTop();
    if (!el || nodes.length === 0) {
      setTransform({ x: 64, y: safeTop, scale: 0.92 });
      return;
    }
    const minX = Math.min(...nodes.map((n) => n.position.x));
    const minY = Math.min(...nodes.map((n) => n.position.y));
    const maxX = Math.max(...nodes.map((n) => n.position.x + NODE_WIDTH));
    const maxY = Math.max(...nodes.map((n) => n.position.y + NODE_HEIGHT));
    const dagW = Math.max(320, maxX - minX);
    const dagH = Math.max(200, maxY - minY);
    const rect = el.getBoundingClientRect();
    const scale = Math.min(
      1,
      Math.max(
        MIN_ZOOM,
        Math.min((rect.width - 140) / dagW, (rect.height - safeTop - 84) / dagH),
      ),
    );
    const x = Math.round((rect.width - dagW * scale) / 2 - minX * scale);
    const y = Math.round(
      Math.max(safeTop, safeTop + (rect.height - safeTop - 72 - dagH * scale) / 2) -
        minY * scale,
    );
    setTransform({ x, y, scale: Number(scale.toFixed(2)) });
  }, [getSafeTop, nodes]);

  const positionNodeBelowHud = useCallback(
    (nodeId: string, scaleOverride?: number) => {
      const target = nodeMap.get(nodeId);
      const el = viewportRef.current;
      if (!target || !el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const safeTop = getSafeTop();
      const targetScale = Math.max(0.85, Math.min(1, scaleOverride ?? transform.scale));
      const sheetWidth = Math.min(820, rect.width - 80);
      const nextX = Math.round(
        Math.max(32, (rect.width - sheetWidth * targetScale) / 2) -
          target.position.x * targetScale,
      );
      const nextY = Math.round(safeTop - target.position.y * targetScale);
      setTransform({ x: nextX, y: nextY, scale: targetScale });
    },
    [getSafeTop, nodeMap, transform.scale],
  );

  const focusNode = useCallback(
    (nodeId: string) => {
      onSelectNode(nodeId);
      setExpandedNodeId(nodeId);
      positionNodeBelowHud(nodeId);
    },
    [onSelectNode, positionNodeBelowHud],
  );

  const didInitialPositionRef = useRef(false);
  useEffect(() => {
    if (didInitialPositionRef.current || !expandedNodeId) return;
    didInitialPositionRef.current = true;
    positionNodeBelowHud(expandedNodeId, 0.92);
  }, [expandedNodeId, positionNodeBelowHud]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && expandedNodeId) {
        setExpandedNodeId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expandedNodeId]);

  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-spatial-interactive="true"]')) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: transform.x,
      originY: transform.y,
    };
    setIsPanning(true);
  };

  const handleCanvasPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    setTransform((prev) => ({
      ...prev,
      x: pan.originX + (event.clientX - pan.startX),
      y: pan.originY + (event.clientY - pan.startY),
    }));
  };

  const finishPan = (event: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore if pointer wasn't captured
    }
    panRef.current = null;
    setIsPanning(false);
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const insideSheet = target.closest(".al-spatial__sheet-scroll");
    if (insideSheet && !event.ctrlKey && !event.metaKey) {
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.08 : -0.08;
      setTransform((prev) => ({
        ...prev,
        scale: Number(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.scale + delta)).toFixed(2)),
      }));
    } else {
      setTransform((prev) => ({
        ...prev,
        x: prev.x - event.deltaX,
        y: prev.y - event.deltaY,
      }));
    }
  };

  const zoomBy = (delta: number) => {
    setTransform((prev) => ({
      ...prev,
      scale: Number(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.scale + delta)).toFixed(2)),
    }));
  };

  return (
    <div
      ref={viewportRef}
      className="al-spatial"
      data-layout="spatial"
      data-panning={isPanning ? "true" : "false"}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={finishPan}
      onPointerCancel={finishPan}
      onWheel={handleWheel}
      style={{
        backgroundPosition: `${transform.x}px ${transform.y}px`,
        backgroundSize: `${Math.round(24 * transform.scale)}px ${Math.round(24 * transform.scale)}px`,
      }}
    >
      {/* Top-Left Architectural Sheet Header */}
      <header className="al-spatial__header" data-spatial-interactive="true">
        <div className="al-spatial__kicker">ATELIER // SPATIAL STUDIO</div>
        <h1 className="al-spatial__title">{courseTitle}</h1>
        <p className="al-spatial__subtitle">
          {courseSubtitle} · <span className="al-tabular">{timeBudgetLabel}</span>
        </p>
      </header>

      {topSlot ? (
        <div className="al-spatial__top-slot" data-spatial-interactive="true">
          {topSlot}
        </div>
      ) : null}

      {/* Transformable Drafting Surface */}
      <div
        className="al-spatial__world"
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
        }}
      >
        <svg
          className="al-spatial__edges"
          width="2400"
          height="1600"
          aria-hidden="true"
        >
          {edges.map((edge) => {
            const dx = Math.max(60, Math.abs(edge.toX - edge.fromX) * 0.45);
            const path = `M ${edge.fromX} ${edge.fromY} C ${edge.fromX + dx} ${edge.fromY}, ${edge.toX - dx} ${edge.toY}, ${edge.toX} ${edge.toY}`;
            return (
              <g key={edge.id}>
                <path
                  d={path}
                  fill="none"
                  stroke={
                    edge.active
                      ? "var(--accent-interactive)"
                      : "var(--border-strong)"
                  }
                  strokeWidth={edge.active ? 2 : 1.5}
                  strokeDasharray={edge.active ? undefined : "4 4"}
                />
                <circle
                  cx={edge.toX}
                  cy={edge.toY}
                  r={3.5}
                  fill={
                    edge.active
                      ? "var(--accent-interactive)"
                      : "var(--ink-muted)"
                  }
                />
              </g>
            );
          })}
        </svg>

        {nodes.map((node, idx) => {
          const isExpanded = expandedNodeId === node.id;
          const isSelected = activeNodeId === node.id;
          const prevNode = nodes[idx - 1];
          const nextNode = nodes[idx + 1];

          return (
            <div
              key={node.id}
              data-spatial-interactive="true"
              className={
                isExpanded
                  ? "al-spatial__node al-spatial__node--expanded"
                  : "al-spatial__node"
              }
              data-selected={isSelected ? "true" : "false"}
              style={{
                left: `${node.position.x}px`,
                top: `${node.position.y}px`,
              }}
            >
              {!isExpanded ? (
                <button
                  type="button"
                  className="al-spatial__card"
                  onClick={() => focusNode(node.id)}
                  aria-expanded={false}
                >
                  <div className="al-spatial__card-head">
                    <span className="al-spatial__card-code">{node.code}</span>
                    <span className="al-spatial__card-badges">
                      {node.provenance ? (
                        <span
                          className="al-spatial__prov-badge"
                          data-override={node.provenance.hasOverride ? "true" : "false"}
                          title={
                            node.provenance.hasOverride
                              ? `${node.provenance.count} source citation(s), includes tribal override`
                              : `${node.provenance.count} authoritative source citation(s)`
                          }
                        >
                          {node.provenance.hasOverride ? "OVR" : "SRC"} · {node.provenance.count}
                        </span>
                      ) : null}
                      <span className="al-spatial__card-min">
                        {node.masteryStatus === "pre-mastered"
                          ? "PRE · "
                          : node.masteryStatus === "mastered"
                            ? "✓ · "
                            : ""}
                        {node.isPruned ? "OPT · " : ""}
                        {node.estimatedMinutes}m
                      </span>
                    </span>
                  </div>
                  <div className="al-spatial__card-title">{node.title}</div>
                  <div className="al-spatial__card-sub">{node.subtitle}</div>
                  <div className="al-spatial__card-foot">
                    <span>Click to expand sheet</span>
                    <span className="al-tabular">
                      ({node.position.x}, {node.position.y})
                    </span>
                  </div>
                </button>
              ) : (
                <article
                  className="al-spatial__sheet"
                  aria-label={`Expanded node sheet: ${node.title}`}
                >
                  <div className="al-spatial__sheet-head">
                    <div className="al-spatial__sheet-meta">
                      <span className="al-spatial__card-code">{node.code}</span>
                      <span className="al-tabular">{node.estimatedMinutes} MIN</span>
                      {node.masteryStatus &&
                      node.masteryStatus !== "unstarted" ? (
                        <span
                          className="al-mastery-pill"
                          data-status={node.masteryStatus}
                        >
                          {node.masteryStatus}
                        </span>
                      ) : null}
                      {node.isPruned ? (
                        <span className="al-shell-badge" data-status="pruned">
                          OPTIONAL
                        </span>
                      ) : null}
                      {node.provenance ? (
                        <span
                          className="al-spatial__prov-badge"
                          data-override={node.provenance.hasOverride ? "true" : "false"}
                        >
                          {node.provenance.hasOverride ? "OVR" : "SRC"} · {node.provenance.count}
                        </span>
                      ) : null}
                      {node.tags.map((tag) => (
                        <span key={tag} className="al-spatial__tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                    <div className="al-spatial__sheet-actions">
                      {prevNode ? (
                        <button
                          type="button"
                          className="al-spatial__hud-btn"
                          onClick={() => focusNode(prevNode.id)}
                        >
                          ← {prevNode.code}
                        </button>
                      ) : null}
                      {nextNode ? (
                        <button
                          type="button"
                          className="al-spatial__hud-btn"
                          onClick={() => focusNode(nextNode.id)}
                        >
                          {nextNode.code} →
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="al-spatial__hud-btn"
                        onClick={() => setExpandedNodeId(null)}
                      >
                        Collapse
                      </button>
                    </div>
                  </div>

                  <div className="al-spatial__sheet-scroll">
                    <h2 className="al-spatial__sheet-title">{node.title}</h2>
                    <p className="al-spatial__sheet-sub">{node.subtitle}</p>
                    <div className="al-spatial__sheet-narrative">{node.narrative}</div>
                    {node.stage ? (
                      <div className="al-spatial__sheet-stage">{node.stage}</div>
                    ) : null}
                    {footerSlot && idx === nodes.length - 1 ? (
                      <div className="al-spatial__footer-slot">{footerSlot}</div>
                    ) : null}
                  </div>
                </article>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom-Left Canvas HUD */}
      <div
        className="al-spatial__hud"
        data-spatial-interactive="true"
        role="toolbar"
        aria-label="Spatial canvas controls"
      >
        <button
          type="button"
          className="al-spatial__hud-btn"
          aria-label="Zoom out"
          onClick={() => zoomBy(-0.1)}
        >
          −
        </button>
        <span className="al-spatial__hud-readout">
          {Math.round(transform.scale * 100)}%
        </span>
        <button
          type="button"
          className="al-spatial__hud-btn"
          aria-label="Zoom in"
          onClick={() => zoomBy(0.1)}
        >
          +
        </button>
        <button
          type="button"
          className="al-spatial__hud-btn"
          onClick={fitCanvas}
        >
          Fit DAG
        </button>
        <span className="al-spatial__hud-sep" aria-hidden="true" />
        <span className="al-spatial__hud-readout">
          NODES {String(nodes.length).padStart(2, "0")}
        </span>
        <span className="al-spatial__hud-readout">
          PAN {Math.round(transform.x)},{Math.round(transform.y)}
        </span>
      </div>
    </div>
  );
}
