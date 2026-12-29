import { useSyncExternalStore } from "react";
import { listBooks, listCompiledCourses } from "../runtime/courseRegistry";
import { completeOnboardingStep, updateOnboarding } from "./onboardingState";

export interface TourStop {
  /** Matches a `data-tour` attribute. A stop whose anchor never shows up is skipped. */
  anchor: string;
  route: string;
  title: string;
  body: string;
}

let stops: TourStop[] = [];
let index = -1;
const listeners = new Set<() => void>();

function publish(nextStops: TourStop[], nextIndex: number): void {
  stops = nextStops;
  index = nextIndex;
  for (const listener of listeners) listener();
}

/** A sprint opens straight into a lesson, so it is preferred over a book. */
export function findSampleCourse(): string | null {
  return listCompiledCourses()[0]?.slug ?? listBooks()[0]?.slug ?? null;
}

export function buildTour(sampleSlug: string): TourStop[] {
  const course = `/course/${sampleSlug}`;
  return [
    {
      anchor: "library-course",
      route: "/",
      title: "Your Library",
      body: "Every course lives here. The samples are ready to open, even without an AI provider.",
    },
    {
      anchor: "lesson-nav",
      route: course,
      title: "Move between lessons",
      body: "Jump to any lesson from here. Your answers and progress save as you go.",
    },
    {
      anchor: "layout-switch",
      route: course,
      title: "Change the layout",
      body: "Press 1 for reading, 2 for a split workbench, or 3 for a map. Nothing you typed is lost.",
    },
    {
      anchor: "mentor",
      route: course,
      title: "Ask the Mentor",
      body: "Press M for local help with the lesson, even offline. Connect a provider in the desktop app for live AI.",
    },
    {
      anchor: "new-course",
      route: "/",
      title: "Make your own",
      body: "Start a course on any topic here.",
    },
  ];
}

export function startTour(sampleSlug: string): void {
  publish(buildTour(sampleSlug), 0);
}

export function goToStop(nextIndex: number): void {
  if (nextIndex >= stops.length) endTour();
  else publish(stops, Math.max(0, nextIndex));
}

/** Ending early still counts: the user has seen enough, and can replay it from setup. */
export function endTour(): void {
  if (index < 0) return;
  publish([], -1);
  updateOnboarding({ tourDoneAt: new Date().toISOString() });
  completeOnboardingStep("look-around");
}

export function useTourStop(): { stop: TourStop | null; index: number; total: number } {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => index,
    () => index,
  );
  return { stop: stops[current] ?? null, index: current, total: stops.length };
}
