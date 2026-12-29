import type { DesignStudio } from "@atelier/schema";
import { scopedKey } from "../platform/profileScope";

export interface StudyClock {
  day: string;
  minutes: number;
  elapsed: number;
  spent: Record<string, number>;
}

export interface Bookmark {
  nodeId: string;
  design: DesignStudio;
  offset: number;
  savedAt: number;
}

export function localDay(now = new Date()): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

function sessionKey(slug: string, kind: "clock" | "bookmark") {
  return scopedKey(`atelier.study.v1.${kind}.${slug}`);
}

export function clearSession(slug: string) {
  try {
    localStorage.removeItem(sessionKey(slug, "clock"));
    localStorage.removeItem(sessionKey(slug, "bookmark"));
  } catch (error) {
    console.warn("Could not clear study session", error);
  }
}

function readRecord(key: string): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const value = JSON.parse(raw);
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
    console.warn("Invalid study session record", key);
  } catch (error) {
    console.warn("Could not read study session", error);
  }
  return null;
}

export function saveSession(slug: string, value: StudyClock | Bookmark): boolean {
  try {
    localStorage.setItem(sessionKey(slug, "day" in value ? "clock" : "bookmark"), JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn("Could not save study session", error);
    return false;
  }
}

export function readBookmark(slug: string): Bookmark | null {
  const value = readRecord(sessionKey(slug, "bookmark"));
  if (!value) return null;
  const { nodeId, design, offset, savedAt } = value;
  if (
    typeof nodeId === "string" &&
    (design === "editorial" || design === "instrument" || design === "spatial") &&
    typeof offset === "number" && Number.isFinite(offset) &&
    typeof savedAt === "number" && Number.isFinite(savedAt)
  ) return { nodeId, design, offset, savedAt };
  console.warn("Invalid study bookmark", slug);
  return null;
}

function seconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function readClock(slug: string, budget: number, day = localDay()): StudyClock {
  const value = readRecord(sessionKey(slug, "clock"));
  const spent: Record<string, number> = {};
  if (value?.spent && typeof value.spent === "object") {
    for (const [id, duration] of Object.entries(value.spent)) {
      if (seconds(duration)) spent[id] = duration;
    }
  }
  // Only the daily allowance resets. Time already spent on unfinished lessons carries over.
  if (value?.day !== day) return { day, minutes: budget, elapsed: 0, spent };
  const minutes = seconds(value.minutes) && value.minutes > 0
    ? Math.min(value.minutes, budget)
    : budget;
  const elapsed = seconds(value.elapsed) ? Math.min(value.elapsed, minutes * 60) : 0;
  return { day, minutes, elapsed, spent };
}

export function advanceClock(clock: StudyClock, nodeId: string, delta: number): StudyClock {
  const counted = Math.min(delta, clock.minutes * 60 - clock.elapsed);
  if (counted <= 0) return clock;
  return {
    ...clock,
    elapsed: clock.elapsed + counted,
    spent: nodeId
      ? { ...clock.spent, [nodeId]: (clock.spent[nodeId] ?? 0) + counted }
      : clock.spent,
  };
}

export interface TrackNode {
  id: string;
  title: string;
  estimatedMinutes: number;
  unitLabel: string;
  href: string;
}

export function planSession(pending: TrackNode[], activeId: string | undefined, clock: StudyClock) {
  const start = Math.max(0, pending.findIndex((node) => node.id === activeId));
  const first = pending[start];
  if (!first) return null;
  const steps = [];
  let available = clock.minutes * 60 - clock.elapsed;
  for (const node of pending.slice(start)) {
    if (node.unitLabel !== first.unitLabel || available <= 0) break;
    const estimate = node.estimatedMinutes * 60 - (clock.spent[node.id] ?? 0);
    // A timer is not proof of mastery. Leave extra practice time for an overdue lesson.
    const duration = estimate > 0 ? Math.min(estimate, available) : available;
    steps.push({ node, duration, partial: duration < estimate, practice: estimate <= 0 });
    available -= duration;
  }
  return { first, steps, duration: clock.minutes * 60 - clock.elapsed - available };
}

export function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder ? `${minutes ? `${minutes}m ` : ""}${remainder}s` : `${minutes}m`;
}
