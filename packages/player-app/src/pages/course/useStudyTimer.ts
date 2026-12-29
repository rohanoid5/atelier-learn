import { useEffect, useRef, useState } from "react";
import { advanceClock, localDay, readClock, saveSession, type StudyClock } from "../../runtime/studySession";
import { useLocalDay } from "../../runtime/useLocalDay";

export function useStudyTimer(slug: string, budget: number, nodeId: string, enabled: boolean) {
  const day = useLocalDay();
  const [clock, setClock] = useState<StudyClock>(() => enabled
    ? readClock(slug, budget, day)
    : { day, minutes: budget, elapsed: 0, spent: {} });
  const [running, setRunning] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const currentNode = useRef(nodeId);
  currentNode.current = nodeId;

  useEffect(() => {
    if (!enabled) return;
    setClock(readClock(slug, budget, day));
    setRunning(false);
  }, [slug, budget, day, enabled]);

  useEffect(() => {
    if (!running) return;
    let last = Date.now();
    let current = clock;
    const tick = () => {
      const now = Date.now();
      if (enabled && localDay(new Date(now)) !== current.day) {
        setRunning(false);
        return;
      }
      const delta = Math.floor((now - last) / 1000);
      if (delta < 1) return;
      last += delta * 1000;
      current = enabled
        ? advanceClock(current, currentNode.current, delta)
        : { ...current, elapsed: current.elapsed + delta };
      setClock(current);
      if (enabled) {
        setSaveError(!saveSession(slug, current));
        if (current.elapsed >= current.minutes * 60) setRunning(false);
      }
    };
    const pause = () => {
      tick();
      setRunning(false);
    };
    const onVisibility = () => {
      if (document.hidden) pause();
    };
    const timer = window.setInterval(tick, 1000);
    if (enabled) {
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("pagehide", pause);
    }
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", pause);
    };
    // Keep one timer per run; rearming it on every tick would accumulate drift.
  }, [running, enabled, slug, day]);

  const reset = () => {
    setRunning(false);
    const next = { ...clock, elapsed: 0 };
    setClock(next);
    if (enabled) setSaveError(!saveSession(slug, next));
  };
  return { clock, running, setRunning, reset, saveError };
}
