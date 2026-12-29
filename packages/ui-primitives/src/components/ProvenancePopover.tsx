import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CourseManifest } from "@atelier/schema";

export type ProvenanceCitation = CourseManifest["citations"][number];

export interface ProvenancePopoverProps {
  citation: ProvenanceCitation;
  /** Short editorial sidenote marker (e.g. 1, 2) */
  marker?: string | number;
  /** Optional older citation superseded by this one, rendered as a monospace diff */
  supersedes?: ProvenanceCitation;
  className?: string;
}

const STATUS_LABELS: Record<ProvenanceCitation["status"], string> = {
  authoritative: "Authoritative",
  "superseded-by-newer": "Superseded",
  "tribal-override": "Tribal Override",
};

function shortDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(0, 10) : iso;
}

export function ProvenancePopover({
  citation,
  marker = 1,
  supersedes,
  className,
}: ProvenancePopoverProps) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);
  const panelId = useId();

  const updatePopoverPosition = useCallback(() => {
    const anchor = chipRef.current;
    if (!anchor) return;
    const anchorRect = anchor.getBoundingClientRect();
    const popRect = popoverRef.current?.getBoundingClientRect();
    const viewportW = window.innerWidth || 1024;
    const viewportH = window.innerHeight || 768;
    const gutter = 12;
    const gap = 6;
    const popW = popRect && popRect.width > 0 ? popRect.width : Math.min(340, viewportW - gutter * 2);
    const popH = popRect && popRect.height > 0 ? popRect.height : 240;

    const clampedLeft = Math.max(
      gutter,
      Math.min(anchorRect.left, viewportW - popW - gutter),
    );
    const fitsBelow = anchorRect.bottom + gap + popH <= viewportH - gutter;
    const top = fitsBelow
      ? anchorRect.bottom + gap
      : Math.max(gutter, anchorRect.top - gap - popH);

    setPopoverPos({ top: Math.round(top), left: Math.round(clampedLeft) });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPopoverPos(null);
      return;
    }
    updatePopoverPosition();
  }, [open, updatePopoverPosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      const inRoot = rootRef.current?.contains(target) ?? false;
      const inPopover = popoverRef.current?.contains(target) ?? false;
      if (!inRoot && !inPopover) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    const handleReposition = () => updatePopoverPosition();
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, updatePopoverPosition]);

  const statusLabel = STATUS_LABELS[citation.status];
  const isConflict = citation.status !== "authoritative";
  const sourceTag = citation.sourceType.toUpperCase();
  const dateStr = shortDate(citation.timestamp);

  const renderDetails = () => (
    <>
      <span className="al-prov__meta">
        <span>
          {sourceTag} · {dateStr}
        </span>
        <span className="al-prov__status" data-status={citation.status}>
          {statusLabel}
        </span>
      </span>
      <span className="al-prov__title">{citation.title}</span>
      {citation.conflictNote ? (
        <span className="al-prov__conflict" style={{ display: "block" }}>
          {citation.conflictNote}
        </span>
      ) : null}
      {supersedes ? (
        <span className="al-prov__diff" style={{ display: "block" }}>
          <span className="al-prov__diff-old">
            - [{supersedes.sourceType.toUpperCase()} {shortDate(supersedes.timestamp)}]{" "}
            {supersedes.title}
          </span>
          <span className="al-prov__diff-new">
            + [{sourceTag} {dateStr}] {citation.title}
          </span>
        </span>
      ) : null}
      {citation.uri ? (
        <a
          className="al-prov__link"
          href={citation.uri}
          target="_blank"
          rel="noreferrer"
        >
          Inspect source ↗
        </a>
      ) : null}
    </>
  );

  return (
    <span
      ref={rootRef}
      className={`al-prov${className ? ` ${className}` : ""}`}
      data-open={open ? "true" : "false"}
      data-highlighted={highlighted ? "true" : "false"}
    >
      {/* Editorial superscript anchor (visible in data-design="editorial") */}
      <button
        type="button"
        className="al-prov__marker"
        data-status={citation.status}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Provenance note ${marker}: ${citation.title}`}
        onClick={() => setOpen((prev) => !prev)}
        onMouseEnter={() => setHighlighted(true)}
        onMouseLeave={() => setHighlighted(false)}
        onFocus={() => setHighlighted(true)}
        onBlur={() => setHighlighted(false)}
      >
        {marker}
        {isConflict ? "!" : ""}
      </button>

      {/* Editorial right-margin sidenote (>=1200px) / inline disclosure (<1200px) */}
      <span
        id={panelId}
        role="note"
        className="al-prov__sidenote"
        data-status={citation.status}
        aria-label={`Margin provenance ${marker}`}
      >
        <span className="al-prov__meta">
          <span>
            [{marker}] {sourceTag} · {dateStr}
          </span>
          <span className="al-prov__status" data-status={citation.status}>
            {statusLabel}
          </span>
        </span>
        <span className="al-prov__title">{citation.title}</span>
        {citation.conflictNote ? (
          <span className="al-prov__conflict" style={{ display: "block" }}>
            {citation.conflictNote}
          </span>
        ) : null}
        {supersedes ? (
          <span className="al-prov__diff" style={{ display: "block" }}>
            <span className="al-prov__diff-old">
              - {supersedes.sourceType.toUpperCase()} ({shortDate(supersedes.timestamp)})
            </span>
            <span className="al-prov__diff-new">
              + {sourceTag} ({dateStr})
            </span>
          </span>
        ) : null}
        {citation.uri ? (
          <a
            className="al-prov__link"
            href={citation.uri}
            target="_blank"
            rel="noreferrer"
          >
            Source ↗
          </a>
        ) : null}
      </span>

      {/* Instrument & Spatial inline monospace diff chip */}
      <button
        ref={chipRef}
        type="button"
        className="al-prov__chip"
        data-status={citation.status}
        title={citation.status === "tribal-override"
          ? "Override: newer evidence replaces earlier guidance"
          : citation.status === "superseded-by-newer" ? "Outdated: a newer source replaces this guidance" : statusLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Provenance: ${sourceTag} ${dateStr} (${statusLabel})`}
        onClick={() => setOpen((prev) => !prev)}
      >
        {isConflict ? (
          <span>{citation.status === "tribal-override" ? "[OVR]" : "[STALE]"}</span>
        ) : null}
        <span>{sourceTag}</span>
        <span className="al-prov__chip-sep">/</span>
        <span>{dateStr}</span>
      </button>

      {/* Instrument & Spatial anchored popover (portaled to body to avoid pane/sheet clipping) */}
      {open && typeof document !== "undefined"
        ? createPortal(
            <span
              ref={popoverRef}
              role="dialog"
              aria-label="Source provenance details"
              className="al-prov__popover"
              style={
                popoverPos
                  ? { top: `${popoverPos.top}px`, left: `${popoverPos.left}px` }
                  : undefined
              }
            >
              {renderDetails()}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
