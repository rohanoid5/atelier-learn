import { useState } from "react";
import { useFlag } from "../../flags";
import {
  isOnboardingComplete,
  updateOnboarding,
  useOnboarding,
  type OnboardingStepId,
} from "../../onboarding/onboardingState";
import { onboardingSteps } from "../../onboarding/steps";
import { CreateStep } from "./CreateStep";
import { FirstLesson } from "./FirstLesson";
import { LookAroundStep } from "./LookAroundStep";
import { ProviderStep } from "./ProviderStep";
import { SourcesStep } from "./SourcesStep";

export function WelcomePage({ navigate }: { navigate: (path: string) => void }) {
  const onboarding = useOnboarding();
  const learnerFirst = useFlag("first-five-minutes") === "on";
  const steps = onboardingSteps();
  const isDone = (id: OnboardingStepId) => onboarding.completedSteps.includes(id);
  const [activeId, setActiveId] = useState<OnboardingStepId>(
    () => steps.find((s) => !s.optional && !isDone(s.id))?.id ?? "create",
  );
  const activeIndex = Math.max(
    0,
    steps.findIndex((s) => s.id === activeId),
  );
  const active = steps[activeIndex]!;
  const complete = isOnboardingComplete(onboarding);
  const goNext = () => {
    const next = steps[activeIndex + 1];
    if (next) setActiveId(next.id);
  };

  return (
    <main className="al-welcome" aria-labelledby="welcome-title" data-learner-first={learnerFirst}>
      <header className="al-intake__masthead">
        <h1 id="welcome-title" className="al-intake__title">
          {complete ? "You're all set" : "Welcome to Atelier"}
        </h1>
        <p className="al-intake__lede">
          Atelier turns a topic and your own sources into an interactive course.
          Do these in any order, or skip them and come back later.
        </p>
      </header>

      <div className="al-welcome__body">
        <nav className="al-welcome__steps" aria-label="Setup steps">
          <ol>
            {steps.map((step) => (
              <li key={step.id}>
                <button
                  type="button"
                  className="al-welcome__step"
                  aria-current={step.id === active.id ? "step" : undefined}
                  data-done={isDone(step.id) ? "true" : "false"}
                  onClick={() => setActiveId(step.id)}
                >
                  <span className="al-welcome__mark" aria-hidden="true">
                    {isDone(step.id) ? "✓" : ""}
                  </span>
                  <span className="al-welcome__step-text">
                    <span className="al-welcome__step-title">
                      {step.title}
                      {isDone(step.id) ? (
                        <span className="al-visually-hidden"> (done)</span>
                      ) : null}
                    </span>
                    <span className="al-welcome__step-summary">
                      {step.optional ? "Optional. " : ""}
                      {step.summary}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="al-intake-btn"
            data-variant={complete ? "primary" : "ghost"}
            onClick={() => {
              if (!complete) updateOnboarding({ dismissedAt: new Date().toISOString() });
              navigate("/");
            }}
          >
            {complete ? "Go to your Library" : "Skip setup"}
          </button>
        </nav>

        <section className="al-welcome__panel" aria-labelledby="welcome-step-title">
          <h2 id="welcome-step-title">{active.title}</h2>
          {active.id === "provider" ? <ProviderStep onContinue={goNext} /> : null}
          {active.id === "sources" ? <SourcesStep onContinue={goNext} /> : null}
          {active.id === "look-around" && learnerFirst ? (
            <>
              <FirstLesson onContinue={goNext} />
              <details className="al-welcome__tour">
                <summary>Explore the interface and shortcuts</summary>
                <LookAroundStep navigate={navigate} onContinue={goNext} />
              </details>
            </>
          ) : active.id === "look-around" ? (
            <LookAroundStep navigate={navigate} onContinue={goNext} />
          ) : null}
          {active.id === "create" ? (
            <CreateStep
              navigate={navigate}
              onConnectProvider={() => setActiveId("provider")}
            />
          ) : null}
        </section>
      </div>
    </main>
  );
}
