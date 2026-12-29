import { afterEach, expect, it } from "vitest";
import { advanceClock, planSession, readClock, saveSession } from "./studySession";

const first = { id: "intro", estimatedMinutes: 22, unitLabel: "Day 1", title: "Intro", href: "/intro" };
const second = { ...first, id: "lab", estimatedMinutes: 25, title: "Lab", href: "/lab" };

afterEach(() => localStorage.clear());

it("splits only the last lesson and subtracts the time already studied down to the second", () => {
  const clock = advanceClock(readClock("redis", 45), first.id, 61);
  const plan = planSession([first, second], first.id, clock);
  expect(plan?.duration).toBe(45 * 60 - 61);
  expect(plan?.steps).toMatchObject([
    { duration: 22 * 60 - 61, partial: false },
    { duration: 23 * 60, partial: true },
  ]);
  expect(planSession([first, second], "removed", clock)?.first).toEqual(first);
});

it("restores the course allowance on the next day but carries forward unfinished work", () => {
  const clock = advanceClock(readClock("book", 10, "2026-12-29"), first.id, 650);
  saveSession("book", clock);
  expect(planSession([first, second], first.id, clock)?.steps).toHaveLength(0);
  const tomorrow = readClock("book", 45, "2026-12-30");
  expect(planSession([first, second], first.id, tomorrow)?.duration).toBe(37 * 60);
  expect(readClock("other", 45, clock.day).elapsed).toBe(0);
});
