import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bookNeighbors } from "./BookTree";
import { useFlag } from "../flags";
import { scopedKey } from "../platform/profileScope";
import type { ShellLayoutProps } from "./types";

const NODE_WIDTH = 276;
const NODE_HEIGHT = 132;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.6;
const DRAG_THRESHOLD_PX = 5;

type SpatialFilter = "all" | "pending" | "mastered" | "overrides" | `day-${number}`;

function positionStorageKey(courseTitle: string): string {
  const slug = courseTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return scopedKey(`atelier.spatial.positions.v1.${slug || "default"}`);
}

function loadSavedPositions(
  courseTitle: string,
): Record<string, { x: number; y: number }> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(positionStorageKey(courseTitle));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, { x: number; y: number }> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        v &&
        typeof v === "object" &&
        typeof (v as { x?: unknown }).x === "number" &&
        typeof (v as { y?: unknown }).y === "number"
      ) {
        out[k] = {
          x: (v as { x: number }).x,
          y: (v as { y: number }).y,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveCustomPositions(
  courseTitle: string,
  positions: Record<string, { x: number; y: number }>,
): void {
  if (typeof window === "undefined") return;
  try {
    if (Object.keys(positions).length === 0) {
      window.localStorage.removeItem(positionStorageKey(courseTitle));
    } else {
      window.localStorage.setItem(
        positionStorageKey(courseTitle),
        JSON.stringify(positions),
      );
    }
  } catch {
    // Ignore storage quota restrictions
  }
}

function formatMasteryLabel(status?: string): string {
  switch (status) {
    case "completed":
      return "Completed";
    case "mastered":
      return "Mastered";
    case "pre-mastered":
      return "Pre-mastered";
    case "in-progress":
      return "In progress";
    default:
      return "Unstarted";
  }
}

export function SpatialLayout({
  courseTitle,
  courseSubtitle,
  timeBudgetLabel,
  nodes,
  activeNodeId,
  onSelectNode,
  topSlot,
  footerSlot,
  book,
}: ShellLayoutProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const guided = useFlag("guided-workshops") === "on";
  const sourceLabel = (override: boolean) => guided
    ? (override ? "Override" : "Sources") : (override ? "OVR" : "SRC");
  const [showCanvas, setShowCanvas] = useState(false);
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(activeNodeId);
  const prevActiveNodeRef = useRef(activeNodeId);
  const [transform, setTransform] = useState({ x: 48, y: 170, scale: 0.88 });
  const [isPanning, setIsPanning] = useState(false);
  const [activeFilter, setActiveFilter] = useState<SpatialFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [customPositions, setCustomPositions] = useState<
    Record<string, { x: number; y: number }>
  >(() => loadSavedPositions(courseTitle));
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);

  const dragRef = useRef<{
    nodeId: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickNodeRef = useRef<string | null>(null);

  useEffect(() => {
    setCustomPositions(loadSavedPositions(courseTitle));
  }, [courseTitle]);

  useEffect(() => {
    if (prevActiveNodeRef.current !== activeNodeId) {
      prevActiveNodeRef.current = activeNodeId;
      setExpandedNodeId(activeNodeId);
    }
  }, [activeNodeId]);

  // A book has two map levels: its chapters, and the lessons of one chapter.
  const viewKey = book
    ? book.overviewOpen
      ? "overview"
      : book.activeChapterId
    : "course";
  const activeChapter = book?.chapters.find((c) => c.id === book.activeChapterId);

  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const resolvedPosition = useCallback(
    (node: ShellLayoutProps["nodes"][number]) =>
      customPositions[node.id] ?? node.position,
    [customPositions],
  );

  const nodeMap = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );

  const availableDays = useMemo(() => {
    const days = new Set<number>();
    for (const node of nodes) {
      if (node.dayIndex) days.add(node.dayIndex);
    }
    return [...days].sort((a, b) => a - b);
  }, [nodes]);

  const hasAnyOverrides = useMemo(
    () => nodes.some((n) => n.provenance?.hasOverride),
    [nodes],
  );

  const matchingNodeIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = new Set<string>();
    for (const node of nodes) {
      const isMastered =
        node.masteryStatus === "mastered" ||
        node.masteryStatus === "pre-mastered";
      if (activeFilter === "mastered" && !isMastered) continue;
      if (activeFilter === "pending" && isMastered) continue;
      if (activeFilter === "overrides" && !node.provenance?.hasOverride) continue;
      if (activeFilter.startsWith("day-")) {
        const dayNum = Number(activeFilter.slice(4));
        if (node.dayIndex !== dayNum) continue;
      }
      if (q) {
        const hay = `${node.code} ${node.title} ${node.subtitle} ${node.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      matched.add(node.id);
    }
    return matched;
  }, [activeFilter, nodes, searchQuery]);

  const isFiltering = activeFilter !== "all" || searchQuery.trim().length > 0;

  const edges = useMemo(() => {
    const out: Array<{
      id: string;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      active: boolean;
      dimmed: boolean;
    }> = [];

    for (const node of nodes) {
      const toPos = resolvedPosition(node);
      for (const prereqId of node.prerequisites) {
        const prereq = nodeMap.get(prereqId);
        if (!prereq) continue;
        const fromPos = resolvedPosition(prereq);
        out.push({
          id: `${prereq.id}->${node.id}`,
          fromX: fromPos.x + NODE_WIDTH,
          fromY: fromPos.y + NODE_HEIGHT / 2,
          toX: toPos.x,
          toY: toPos.y + NODE_HEIGHT / 2,
          active:
            node.id === activeNodeId ||
            prereq.id === activeNodeId ||
            node.id === expandedNodeId,
          dimmed:
            isFiltering &&
            !matchingNodeIds.has(node.id) &&
            !matchingNodeIds.has(prereq.id),
        });
      }
    }
    return out;
  }, [
    activeNodeId,
    expandedNodeId,
    isFiltering,
    matchingNodeIds,
    nodeMap,
    nodes,
    resolvedPosition,
  ]);

  const getSafeTop = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return 188;
    const viewportTop = el.getBoundingClientRect().top;
    let maxBottom = 96;
    const hudTop = el.querySelector(".al-spatial__hud-top");
    if (hudTop) {
      const rect = hudTop.getBoundingClientRect();
      if (rect.height > 0) {
        maxBottom = Math.max(maxBottom, rect.bottom - viewportTop);
      }
    }
    return Math.max(108, Math.ceil(maxBottom + 16));
  }, []);

  const fitCanvas = useCallback((sheetOpen: boolean) => {
    const el = viewportRef.current;
    const safeTop = getSafeTop();
    if (!el || nodes.length === 0) {
      setTransform({ x: 48, y: safeTop, scale: 0.9 });
      return;
    }
    const positions = nodes.map((n) => resolvedPosition(n));
    const minX = Math.min(...positions.map((p) => p.x));
    const minY = Math.min(...positions.map((p) => p.y));
    const maxX = Math.max(...positions.map((p) => p.x + NODE_WIDTH));
    const maxY = Math.max(...positions.map((p) => p.y + NODE_HEIGHT));
    const dagW = Math.max(320, maxX - minX);
    const dagH = Math.max(200, maxY - minY);
    const rect = el.getBoundingClientRect();
    const usableW = sheetOpen
      ? Math.max(280, rect.width - Math.min(760, rect.width - 24) - 48)
      : rect.width - 96;
    const scale = Math.min(
      1,
      Math.max(
        MIN_ZOOM,
        Math.min(usableW / dagW, (rect.height - safeTop - 80) / dagH),
      ),
    );
    const x = Math.round(Math.max(24, (usableW - dagW * scale) / 2 + 24) - minX * scale);
    const y = Math.round(
      Math.max(safeTop, safeTop + (rect.height - safeTop - 72 - dagH * scale) / 2) -
        minY * scale,
    );
    setTransform({ x, y, scale: Number(scale.toFixed(2)) });
  }, [getSafeTop, nodes, resolvedPosition]);

  const panNodeIntoView = useCallback(
    (nodeId: string, scaleOverride?: number) => {
      const target = nodeMap.get(nodeId);
      const el = viewportRef.current;
      if (!target || !el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const safeTop = getSafeTop();
      const targetScale = Math.max(
        0.72,
        Math.min(0.95, scaleOverride ?? transform.scale),
      );
      const pos = resolvedPosition(target);
      const nextX = Math.round(48 - pos.x * targetScale);
      const nextY = Math.round(safeTop + 16 - pos.y * targetScale);
      setTransform({ x: nextX, y: nextY, scale: targetScale });
    },
    [getSafeTop, nodeMap, resolvedPosition, transform.scale],
  );

  const focusNode = useCallback(
    (nodeId: string) => {
      onSelectNode(nodeId);
      if (nodeMap.get(nodeId)?.opensLevel) return;
      setExpandedNodeId(nodeId);
      panNodeIntoView(nodeId);
    },
    [nodeMap, onSelectNode, panNodeIntoView],
  );

  // Frame the map on first render, and again whenever a book changes level.
  const positionedViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (positionedViewRef.current === viewKey) return;
    const changedLevel = positionedViewRef.current !== null;
    positionedViewRef.current = viewKey;
    if (changedLevel) {
      setActiveFilter("all");
      setSearchQuery("");
      setExpandedNodeId(activeNodeId || null);
    }
    const target = changedLevel ? activeNodeId : expandedNodeId;
    if (target) {
      panNodeIntoView(target, 0.88);
    } else {
      fitCanvas(false);
    }
  }, [activeNodeId, expandedNodeId, fitCanvas, panNodeIntoView, viewKey]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && expandedNodeId) {
        setExpandedNodeId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expandedNodeId]);

  const handleNodePointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    node: ShellLayoutProps["nodes"][number],
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const pos = resolvedPosition(node);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      nodeId: node.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
  };

  const handleNodePointerMove = (
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    if (!drag.moved) {
      drag.moved = true;
      setDraggingNodeId(drag.nodeId);
    }
    const nextPos = {
      x: Math.round(drag.originX + dx / transform.scale),
      y: Math.round(drag.originY + dy / transform.scale),
    };
    setCustomPositions((prev) => ({
      ...prev,
      [drag.nodeId]: nextPos,
    }));
  };

  const finishNodeDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore if pointer wasn't captured
    }
    if (drag.moved) {
      suppressClickNodeRef.current = drag.nodeId;
      setCustomPositions((prev) => {
        saveCustomPositions(courseTitle, prev);
        return prev;
      });
    }
    dragRef.current = null;
    setDraggingNodeId(null);
  };

  const resetCustomLayout = () => {
    setCustomPositions({});
    saveCustomPositions(courseTitle, {});
  };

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
    if (target.closest(".al-spatial__mobile-list, .al-spatial__top-slot")) return;
    const insideSheet = target.closest(".al-spatial__sheet-scroll");
    if (insideSheet && !event.ctrlKey && !event.metaKey) {
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 0.08 : -0.08);
    } else {
      setTransform((prev) => ({
        ...prev,
        x: prev.x - event.deltaX,
        y: prev.y - event.deltaY,
      }));
    }
  };

  const zoomBy = (delta: number) => {
    if (delta < 0 && transform.scale <= MIN_ZOOM && book && !book.overviewOpen) {
      book.onOpenOverview();
      return;
    }
    setTransform((prev) => ({
      ...prev,
      scale: Number(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.scale + delta)).toFixed(2)),
    }));
  };

  const expandedIndex = expandedNodeId
    ? nodes.findIndex((n) => n.id === expandedNodeId)
    : -1;
  const expandedNode = expandedIndex >= 0 ? nodes[expandedIndex] : null;
  const bookSteps = book && expandedNode ? bookNeighbors(book) : null;
  const prevExpanded = bookSteps
    ? bookSteps.prev && { id: bookSteps.prev.key, code: bookSteps.prev.code }
    : expandedIndex > 0
      ? nodes[expandedIndex - 1]
      : null;
  const nextExpanded = bookSteps
    ? bookSteps.next && { id: bookSteps.next.key, code: bookSteps.next.code }
    : expandedIndex >= 0
      ? nodes[expandedIndex + 1]
      : null;
  const openStep = (id: string) =>
    nodeMap.has(id) ? focusNode(id) : book?.onOpen(id);
  const hasCustomPositions = Object.keys(customPositions).length > 0;

  return (
    <div
      ref={viewportRef}
      className="al-spatial"
      data-layout="spatial"
      data-panning={isPanning ? "true" : "false"}
      data-sheet-open={expandedNode ? "true" : "false"}
      data-list={guided && !showCanvas}
      data-guided={guided}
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
      {/* Unified Top-Left Architectural HUD Stack (Header + Filter Bar + Course Toolbar) */}
      <div className="al-spatial__hud-top" data-spatial-interactive="true">
        <header className="al-spatial__header">
          <div className="al-spatial__header-row">
            <div>
              <div className="al-spatial__kicker">ATELIER // SPATIAL STUDIO</div>
              {book ? (
                <nav className="al-spatial__crumbs" aria-label="Book level">
                  <button
                    type="button"
                    className="al-spatial__crumb"
                    aria-current={book.overviewOpen ? "page" : undefined}
                    onClick={book.onOpenOverview}
                  >
                    Book Overview
                  </button>
                  {!book.overviewOpen && activeChapter ? (
                    <>
                      <span aria-hidden="true">/</span>
                      <span className="al-spatial__crumb" aria-current="page">
                        {activeChapter.code} {activeChapter.title}
                      </span>
                    </>
                  ) : null}
                </nav>
              ) : null}
              <h1 className="al-spatial__title">{courseTitle}</h1>
              <p className="al-spatial__subtitle">
                {courseSubtitle} ·{" "}
                <span className="al-tabular">{timeBudgetLabel}</span>
              </p>
            </div>
          </div>

          <div
            className="al-spatial__filters"
            role="search"
            data-tour="lesson-nav"
            aria-label={guided ? "Filter learning map" : "Filter concept DAG"}
          >
            <input
              type="search"
              className="al-spatial__search"
              placeholder={guided ? "Search the map…" : "Filter nodes…"}
              aria-label={guided ? "Search the map" : "Filter DAG nodes"}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <div className="al-spatial__filter-chips" role="group" aria-label={guided ? "Map filters" : "DAG filters"}>
              <button
                type="button"
                className="al-spatial__chip"
                data-active={activeFilter === "all" ? "true" : "false"}
                onClick={() => setActiveFilter("all")}
              >
                All
              </button>
              {!guided && availableDays.map((day) => {
                const key: SpatialFilter = `day-${day}`;
                return (
                  <button
                    key={key}
                    type="button"
                    className="al-spatial__chip"
                    data-active={activeFilter === key ? "true" : "false"}
                    onClick={() => setActiveFilter(key)}
                  >
                    D{day}
                  </button>
                );
              })}
              <button
                type="button"
                className="al-spatial__chip"
                data-active={activeFilter === "pending" ? "true" : "false"}
                onClick={() => setActiveFilter("pending")}
              >
                Pending
              </button>
              <button
                type="button"
                className="al-spatial__chip"
                data-active={activeFilter === "mastered" ? "true" : "false"}
                onClick={() => setActiveFilter("mastered")}
              >
                Mastered
              </button>
              {hasAnyOverrides ? (
                <button
                  type="button"
                  className="al-spatial__chip"
                  data-active={activeFilter === "overrides" ? "true" : "false"}
                  onClick={() => setActiveFilter("overrides")}
                >
                  {guided ? "Overrides" : "OVR"}
                </button>
              ) : null}
              {guided && (
                <button type="button" className="al-spatial__chip al-spatial__mobile-toggle"
                  onClick={() => setShowCanvas(!showCanvas)}>
                  {showCanvas ? "Show list" : "Show map"}
                </button>
              )}
            </div>
          </div>
        </header>

        {topSlot ? <div className="al-spatial__top-slot">{topSlot}</div> : null}
      </div>

      {guided && !showCanvas && !expandedNode && (
        <nav className="al-spatial__mobile-list" data-spatial-interactive="true" aria-label="Learning map list">
          {nodes.filter((node) => matchingNodeIds.has(node.id)).map((node) => (
            <button key={node.id} type="button" onClick={() => focusNode(node.id)}>
              <span>{node.code} · {node.estimatedMinutes} min · {formatMasteryLabel(node.masteryStatus)}</span>
              {node.title}
            </button>
          ))}
          {!matchingNodeIds.size && <p>No matching lessons. Try a different filter.</p>}
        </nav>
      )}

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
              <g key={edge.id} opacity={edge.dimmed ? 0.25 : 1}>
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

        {nodes.map((node) => {
          const isExpanded = expandedNodeId === node.id;
          const isSelected = activeNodeId === node.id;
          const isDimmed = isFiltering && !matchingNodeIds.has(node.id);
          const pos = resolvedPosition(node);
          const unmetPrereqCount = node.prerequisites.filter((prereqId) => {
            const prereqStatus = nodeMap.get(prereqId)?.masteryStatus;
            return (
              prereqStatus !== "mastered" && prereqStatus !== "pre-mastered"
            );
          }).length;
          const masteryStatus = node.masteryStatus ?? "unstarted";
          const readinessLabel =
            node.prerequisites.length === 0
              ? "Foundational"
              : unmetPrereqCount === 0
                ? "Prereqs met"
                : `${unmetPrereqCount} prereq${unmetPrereqCount === 1 ? "" : "s"} pending`;

          return (
            <div
              key={node.id}
              data-spatial-interactive="true"
              className="al-spatial__node"
              data-selected={isSelected ? "true" : "false"}
              data-expanded={isExpanded ? "true" : "false"}
              data-dimmed={isDimmed ? "true" : "false"}
              data-dragging={draggingNodeId === node.id ? "true" : "false"}
              style={{
                left: `${pos.x}px`,
                top: `${pos.y}px`,
              }}
            >
              <button
                type="button"
                className="al-spatial__card"
                data-mastery={masteryStatus}
                aria-expanded={node.opensLevel ? undefined : isExpanded}
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onPointerMove={handleNodePointerMove}
                onPointerUp={finishNodeDrag}
                onPointerCancel={finishNodeDrag}
                onClick={() => {
                  if (suppressClickNodeRef.current === node.id) {
                    suppressClickNodeRef.current = null;
                    return;
                  }
                  focusNode(node.id);
                }}
              >
                <div className="al-spatial__card-head">
                  <span className="al-spatial__card-code">{node.code}</span>
                  <span className="al-spatial__card-badges">
                    {node.provenance ? (
                      <span
                        className="al-spatial__prov-badge"
                        data-override={
                          node.provenance.hasOverride ? "true" : "false"
                        }
                        title={
                          node.provenance.hasOverride
                            ? `${node.provenance.count} source citation(s), includes tribal override`
                            : `${node.provenance.count} authoritative source citation(s)`
                        }
                      >
                        {sourceLabel(node.provenance.hasOverride)} ·{" "}
                        {node.provenance.count}
                      </span>
                    ) : null}
                    <span className="al-spatial__card-min">
                      {node.isPruned ? "OPT · " : ""}
                      {node.estimatedMinutes}m
                    </span>
                  </span>
                </div>
                <div className="al-spatial__card-title">{node.title}</div>
                <div className="al-spatial__card-sub">{node.subtitle}</div>
                {node.progress ? (
                  <div className="al-spatial__card-progress">
                    <span className="al-book-bar" aria-hidden="true">
                      <span style={{ width: `${node.progress.percent}%` }} />
                    </span>
                    <span className="al-tabular">
                      {node.progress.mastered}/{node.progress.total}
                    </span>
                  </div>
                ) : null}
                <div className="al-spatial__card-foot">
                  <span
                    className="al-spatial__mastery-dot-wrap"
                    data-status={masteryStatus}
                  >
                    <span className="al-spatial__mastery-dot" aria-hidden="true" />
                    <span>{formatMasteryLabel(masteryStatus)}</span>
                  </span>
                  <span
                    className="al-spatial__prereq-state"
                    data-ready={unmetPrereqCount === 0 ? "true" : "false"}
                  >
                    {readinessLabel}
                  </span>
                </div>
              </button>
            </div>
          );
        })}
      </div>

      {/* Clean Docked Right-Hand Architectural Sheet (Zero Canvas Collision & 1:1 Scale) */}
      {expandedNode ? (
        <article
          className="al-spatial__sheet"
          data-spatial-interactive="true"
          aria-label={`Expanded node sheet: ${expandedNode.title}`}
        >
          <div className="al-spatial__sheet-head">
            <div className="al-spatial__sheet-meta">
              <span className="al-spatial__card-code">{expandedNode.code}</span>
              <span className="al-tabular">
                {expandedNode.estimatedMinutes} MIN
              </span>
              {expandedNode.masteryStatus &&
              expandedNode.masteryStatus !== "unstarted" ? (
                <span
                  className="al-mastery-pill"
                  data-status={expandedNode.masteryStatus}
                >
                  {expandedNode.masteryStatus}
                </span>
              ) : null}
              {expandedNode.isPruned ? (
                <span className="al-shell-badge" data-status="pruned">
                  OPTIONAL
                </span>
              ) : null}
              {expandedNode.provenance ? (
                <span
                  className="al-spatial__prov-badge"
                  data-override={
                    expandedNode.provenance.hasOverride ? "true" : "false"
                  }
                >
                  {sourceLabel(expandedNode.provenance.hasOverride)} ·{" "}
                  {expandedNode.provenance.count}
                </span>
              ) : null}
              {expandedNode.tags.map((tag) => (
                <span key={tag} className="al-spatial__tag">
                  {tag}
                </span>
              ))}
            </div>
            <div className="al-spatial__sheet-actions">
              {prevExpanded ? (
                <button
                  type="button"
                  className="al-spatial__hud-btn"
                  onClick={() => openStep(prevExpanded.id)}
                >
                  ← {prevExpanded.code}
                </button>
              ) : null}
              {nextExpanded ? (
                <button
                  type="button"
                  className="al-spatial__hud-btn"
                  onClick={() => openStep(nextExpanded.id)}
                >
                  {nextExpanded.code} →
                </button>
              ) : null}
              <button
                type="button"
                className="al-spatial__hud-btn"
                onClick={() => setExpandedNodeId(null)}
              >
                {guided ? "Back to map" : "Collapse"}
              </button>
            </div>
          </div>

          <div className="al-spatial__sheet-scroll">
            <h2 className="al-spatial__sheet-title">{expandedNode.title}</h2>
            <p className="al-spatial__sheet-sub">{expandedNode.subtitle}</p>
            {guided && expandedNode.editorialFlow?.length ? (
              expandedNode.editorialFlow.map((segment) => (
                <div key={segment.key} className={`al-spatial__sheet-${segment.kind}`}>
                  {segment.content}
                </div>
              ))
            ) : (
              <>
                <div className="al-spatial__sheet-narrative">{expandedNode.narrative}</div>
                {expandedNode.stage && (
                  <div className="al-spatial__sheet-stage">{expandedNode.stage}</div>
                )}
              </>
            )}
            {footerSlot && (book || expandedIndex === nodes.length - 1) ? (
              <div className="al-spatial__footer-slot">{footerSlot}</div>
            ) : null}
          </div>
        </article>
      ) : null}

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
          onClick={() => fitCanvas(expandedNodeId !== null)}
        >
          {guided ? "Fit map" : "Fit DAG"}
        </button>
        {hasCustomPositions ? (
          <button
            type="button"
            className="al-spatial__hud-btn"
            onClick={resetCustomLayout}
          >
            Reset layout
          </button>
        ) : null}
        <span className="al-spatial__hud-sep" aria-hidden="true" />
        <span className="al-spatial__hud-readout">
          NODES {String(matchingNodeIds.size).padStart(2, "0")}/
          {String(nodes.length).padStart(2, "0")}
        </span>
      </div>
    </div>
  );
}
