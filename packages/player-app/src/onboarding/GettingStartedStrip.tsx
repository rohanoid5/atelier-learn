import { useFlag } from "../flags";
import {
  isOnboardingComplete,
  requiredSteps,
  updateOnboarding,
  useOnboarding,
} from "./onboardingState";
import { onboardingSteps } from "./steps";

export function GettingStartedStrip({ navigate }: { navigate: (path: string) => void }) {
  const enabled = useFlag("onboarding") === "on";
  const learnerFirst = useFlag("first-five-minutes") === "on";
  const onboarding = useOnboarding();
  if (!enabled || onboarding.dismissedAt || isOnboardingComplete(onboarding)) return null;

  const required = requiredSteps();
  const done = required.filter((id) => onboarding.completedSteps.includes(id)).length;
  const next = onboardingSteps().find(
    (step) => !step.optional && !onboarding.completedSteps.includes(step.id),
  );
  const tryLesson = learnerFirst && next?.id === "look-around";

  return (
    <section className="al-setup-strip" aria-label="Getting started">
      <p>
        <strong>{tryLesson ? "New to Atelier?" : "Getting started"}</strong>
        {tryLesson ? <span>Try a one-minute lesson without setting up AI.</span> : (
          <>
            <span className="al-setup-strip__count">
              {done} of {required.length} done
            </span>
            {next ? <span>Next: {next.title.toLowerCase().replace(/\bai\b/, "AI")}</span> : null}
          </>
        )}
      </p>
      <div className="al-intake-actions">
        <button
          type="button"
          className="al-intake-btn"
          data-variant="secondary"
          onClick={() => navigate("/welcome")}
        >
          {tryLesson ? "Try a lesson" : "Continue setup"}
        </button>
        <button
          type="button"
          className="al-intake-btn"
          data-variant="ghost"
          onClick={() => updateOnboarding({ dismissedAt: new Date().toISOString() })}
        >
          Dismiss
        </button>
      </div>
    </section>
  );
}
