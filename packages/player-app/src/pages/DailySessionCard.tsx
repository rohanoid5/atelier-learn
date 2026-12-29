import React from "react";
import { useFlag } from "../flags";
import { formatRouteHref } from "../platform";
import { formatDuration, planSession, readClock, saveSession, type TrackNode } from "../runtime/studySession";
import { useLocalDay } from "../runtime/useLocalDay";

export function DailySessionCard(props: {
  slug: string;
  courseTitle: string;
  budget: number;
  pending: TrackNode[];
  activeId?: string;
  isContinuation: boolean;
  navigate: (path: string) => void;
}) {
  const { slug, courseTitle, budget, pending, activeId, isContinuation, navigate } = props;
  const day = useLocalDay();
  const learnerFirst = useFlag("first-five-minutes") === "on";
  const [saved, setSaved] = React.useState(() => readClock(slug, budget));
  const [error, setError] = React.useState(false);
  const clock = saved.day === day ? saved : readClock(slug, budget, day);
  const plan = planSession(pending, activeId, clock);
  if (!plan) return null;
  const options = [...new Set([10, 15, 30, clock.minutes, budget])]
    .filter((m) => m <= budget && m * 60 >= clock.elapsed)
    .sort((a, b) => a - b);

  return (
    <section className="al-home-upnext" aria-label="Up next study session" data-testid="home-up-next">
      <div className="al-home-upnext__main">
        <span className="al-intake__kicker">
          {plan.duration ? `${learnerFirst && isContinuation ? "Continue learning" : "Today"} · ${plan.first.unitLabel}` : "Done for today"}
        </span>
        <h2 className="al-home-upnext__title">{courseTitle}</h2>
        <p className="al-home-upnext__meta al-tabular">
          {clock.elapsed > 0 ? `${formatDuration(clock.elapsed)} studied · ` : null}
          {options.length > 1 ? (
            <label>
              Today's budget{" "}
              <select
                className="al-home-upnext__budget"
                value={clock.minutes}
                onChange={(event) => {
                  const next = { ...clock, minutes: Number(event.target.value) };
                  const ok = saveSession(slug, next);
                  setError(!ok);
                  if (ok) setSaved(next);
                }}
              >
                {options.map((m) => <option key={m} value={m}>{m} min</option>)}
              </select>
            </label>
          ) : `${clock.minutes}m daily budget`}
        </p>
        {error ? <p role="alert">Could not save today's budget. Check device storage.</p> : null}
        {plan.steps.map(({ node, duration, partial, practice }) => (
          <p key={node.id} className="al-home-upnext__meta">
            <span className="al-tabular">{formatDuration(duration)}</span> · {node.title}
            {partial ? " (continue next session)" : practice ? " (extra practice)" : ""}
          </p>
        ))}
        {!plan.duration ? (
          <p className="al-home-upnext__meta">Resume tomorrow: {plan.first.title}</p>
        ) : null}
      </div>
      <a
        href={formatRouteHref(plan.first.href)}
        className="al-intake-btn"
        data-variant="primary"
        onClick={(event) => {
          event.preventDefault();
          navigate(plan.first.href);
        }}
      >
        {plan.duration
          ? learnerFirst
            ? `${isContinuation ? "Resume" : "Start"} session · ${formatDuration(plan.duration)}`
            : `${isContinuation ? "Continue" : "Start"} ${plan.first.unitLabel} (${formatDuration(plan.duration)})`
          : "Keep studying"} →
      </a>
    </section>
  );
}
