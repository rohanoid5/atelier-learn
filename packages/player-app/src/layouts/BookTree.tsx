import React, { useEffect, useMemo, useState } from "react";
import type { BookNav, BookNavChapter, BookNavItem } from "./types";

export function bookNeighbors(book: BookNav): {
  prev: BookNavItem | null;
  next: BookNavItem | null;
} {
  const index = book.sequence.findIndex((item) => item.key === book.activeKey);
  return {
    prev: index > 0 ? book.sequence[index - 1]! : null,
    next: index >= 0 ? (book.sequence[index + 1] ?? null) : null,
  };
}

function isUnsolved(item: BookNavItem): boolean {
  return (
    Boolean(item.attention) ||
    (item.masteryStatus !== "mastered" && item.masteryStatus !== "pre-mastered")
  );
}

function ItemButton({
  item,
  active,
  onOpen,
}: {
  item: BookNavItem;
  active: boolean;
  onOpen: (key: string) => void;
}) {
  const mastered =
    item.masteryStatus === "mastered" || item.masteryStatus === "pre-mastered";
  return (
    <button
      type="button"
      className="al-book-tree__item"
      data-active={active ? "true" : "false"}
      aria-current={active ? "page" : undefined}
      onClick={() => onOpen(item.key)}
    >
      <span className="al-book-tree__code">{item.code}</span>
      <span className="al-book-tree__text">
        <span>{item.title}</span>
        {item.attention ? (
          <span className="al-book-tree__note" data-tone="attention">
            {item.attention}
          </span>
        ) : item.locked ? (
          <span className="al-book-tree__note">Finish the chapter to unlock</span>
        ) : null}
      </span>
      <span className="al-book-tree__meta">
        {mastered ? (
          <>
            <span aria-hidden="true">✓</span>
            <span className="al-visually-hidden">Mastered</span>
          </>
        ) : (
          `${item.estimatedMinutes}m`
        )}
      </span>
    </button>
  );
}

/** Chapter → lesson → project tree shared by the Editorial sidebar and Instrument rail. */
export function BookTree({ book }: { book: BookNav }) {
  const [unsolvedOnly, setUnsolvedOnly] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set([book.activeChapterId]),
  );

  useEffect(() => {
    setExpanded((prev) =>
      prev.has(book.activeChapterId) ? prev : new Set([...prev, book.activeChapterId]),
    );
  }, [book.activeChapterId]);

  // Planned chapters have nothing to solve yet, so the filter leaves them out.
  const chapters = useMemo<BookNavChapter[]>(() => {
    if (!unsolvedOnly) return book.chapters;
    return book.chapters
      .filter((c) => c.status === "ready")
      .map((c) => ({ ...c, projects: [], lessons: c.lessons.filter(isUnsolved) }))
      .filter((c) => c.lessons.length > 0);
  }, [book.chapters, unsolvedOnly]);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="al-book-tree">
      <div className="al-book-tree__filter" role="group" aria-label="Filter lessons">
        <button
          type="button"
          aria-pressed={!unsolvedOnly}
          onClick={() => setUnsolvedOnly(false)}
        >
          All
        </button>
        <button type="button" aria-pressed={unsolvedOnly} onClick={() => setUnsolvedOnly(true)}>
          Unsolved / Weak Spots
        </button>
      </div>

      <nav className="al-book-tree__nav" aria-label="Chapters and lessons">
        {chapters.length === 0 ? (
          <p className="al-book-tree__empty">
            Nothing unsolved in your compiled chapters.
          </p>
        ) : null}
        <ol className="al-book-tree__chapters">
          {chapters.map((chapter) => {
            const open = unsolvedOnly || expanded.has(chapter.id);
            return (
              <li key={chapter.id}>
                <button
                  type="button"
                  className="al-book-tree__chapter"
                  data-active={chapter.id === book.activeChapterId ? "true" : "false"}
                  aria-expanded={open}
                  onClick={() => toggle(chapter.id)}
                >
                  <span className="al-book-tree__code">{chapter.code}</span>
                  <span className="al-book-tree__text">{chapter.title}</span>
                  <span className="al-book-tree__meta">
                    {chapter.status === "ready"
                      ? `${chapter.progress.mastered}/${chapter.progress.total}`
                      : "Planned"}
                  </span>
                </button>
                {open ? (
                  <ol className="al-book-tree__items">
                    {[...chapter.lessons, ...chapter.projects].map((item) => (
                      <li key={item.key}>
                        <ItemButton
                          item={item}
                          active={item.key === book.activeKey}
                          onOpen={book.onOpen}
                        />
                      </li>
                    ))}
                  </ol>
                ) : null}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
