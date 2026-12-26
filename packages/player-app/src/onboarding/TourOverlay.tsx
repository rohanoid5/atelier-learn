import { useEffect, useRef, useState } from "react";
import { endTour, goToStop, useTourStop } from "./tour";

const ANCHOR_TIMEOUT_MS = 5000;
const MEASURE_INTERVAL_MS = 150;
const CARD_WIDTH = 320;
const CARD_HEIGHT_ESTIMATE = 190;
const GAP = 12;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findVisibleAnchor(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const rect = el.getBoundingClientRect();
    const onScreenX = rect.right > 0 && rect.left < window.innerWidth;
    if (rect.width > 0 && rect.height > 0 && onScreenX) return el;
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function placeCard(box: Box): { top: number; left: number; width: number } {
  const width = Math.min(CARD_WIDTH, window.innerWidth - GAP * 2);
  const maxTop = window.innerHeight - CARD_HEIGHT_ESTIMATE - GAP;
  const maxLeft = window.innerWidth - width - GAP;
  // Tall anchors such as a sidebar get the card beside them, everything else below.
  const beside = box.height > window.innerHeight / 2 && box.left + box.width + GAP <= maxLeft;
  if (beside) {
    return { top: clamp(box.top + GAP, GAP, maxTop), left: box.left + box.width + GAP, width };
  }
  const below = box.top + box.height + GAP;
  const top = below <= maxTop ? below : box.top - CARD_HEIGHT_ESTIMATE - GAP;
  return { top: clamp(top, GAP, maxTop), left: clamp(box.left, GAP, maxLeft), width };
}

export function TourOverlay({
  pathname,
  navigate,
}: {
  pathname: string;
  navigate: (path: string) => void;
}) {
  const { stop, index, total } = useTourStop();
  const [box, setBox] = useState<Box | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const directionRef = useRef<1 | -1>(1);
  const running = stop !== null;
  const wasRunning = useRef(false);

  useEffect(() => {
    if (wasRunning.current && !running) navigate("/welcome");
    wasRunning.current = running;
  }, [navigate, running]);

  useEffect(() => {
    if (stop && pathname !== stop.route) navigate(stop.route);
    // Only a new stop moves the page. Leaving it by hand should not pull the user back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop]);

  useEffect(() => {
    setBox(null);
    if (!stop) return;
    let found = false;
    const startedAt = Date.now();
    const measure = () => {
      const anchor = findVisibleAnchor(stop.anchor);
      if (!anchor) {
        setBox(null);
        if (!found && Date.now() - startedAt > ANCHOR_TIMEOUT_MS) {
          goToStop(index === 0 ? 1 : index + directionRef.current);
        }
        return;
      }
      if (!found) {
        found = true;
        anchor.scrollIntoView?.({ block: "center" });
      }
      const { top, left, width, height } = anchor.getBoundingClientRect();
      setBox((prev) =>
        prev &&
        prev.top === top &&
        prev.left === left &&
        prev.width === width &&
        prev.height === height
          ? prev
          : { top, left, width, height },
      );
    };
    measure();
    const timer = window.setInterval(measure, MEASURE_INTERVAL_MS);
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [index, stop]);

  const visible = box !== null;
  useEffect(() => {
    if (visible) nextRef.current?.focus({ preventScroll: true });
  }, [index, visible]);

  useEffect(() => {
    if (!running) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      endTour();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [running]);

  if (!stop || !box) return null;

  const move = (direction: 1 | -1) => {
    directionRef.current = direction;
    goToStop(index + direction);
  };
  const last = index === total - 1;

  return (
    <>
      <div
        className="al-tour__ring"
        aria-hidden="true"
        style={{
          top: box.top - 4,
          left: box.left - 4,
          width: box.width + 8,
          height: box.height + 8,
        }}
      />
      <section
        className="al-tour__card"
        role="dialog"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        style={placeCard(box)}
      >
        <span className="al-tour__count">
          {index + 1} / {total}
        </span>
        <h2 id="tour-title">{stop.title}</h2>
        <p id="tour-body">{stop.body}</p>
        <div className="al-intake-actions">
          <button
            ref={nextRef}
            type="button"
            className="al-intake-btn"
            data-variant="primary"
            onClick={() => move(1)}
          >
            {last ? "Finish" : "Next"}
          </button>
          {index > 0 ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              onClick={() => move(-1)}
            >
              Back
            </button>
          ) : null}
          {!last ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              onClick={endTour}
            >
              End tour
            </button>
          ) : null}
        </div>
      </section>
    </>
  );
}
