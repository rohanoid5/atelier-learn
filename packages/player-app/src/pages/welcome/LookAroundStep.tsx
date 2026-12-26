import { useFlag } from "../../flags";
import {
  completeOnboardingStep,
  useOnboarding,
} from "../../onboarding/onboardingState";
import { findSampleCourse, startTour } from "../../onboarding/tour";

const SHORTCUTS: ReadonlyArray<[keys: string[], action: string]> = [
  [["1", "2", "3"], "Switch between reading, workbench, and map layouts"],
  [["M"], "Open the Mentor to ask about the lesson"],
  [["D"], "Switch between light and dark"],
];

export function LookAroundStep({
  navigate,
  onContinue,
}: {
  navigate: (path: string) => void;
  onContinue: () => void;
}) {
  const tourEnabled = useFlag("onboarding-tour") === "on";
  const { completedSteps } = useOnboarding();
  const done = completedSteps.includes("look-around");
  const sample = findSampleCourse();

  return (
    <>
      <p>
        {tourEnabled
          ? "A one-minute tour of the Library and a finished sample course."
          : "Open a finished sample course and try it."}
      </p>
      <dl className="al-welcome__keys">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={action}>
            <dt>
              {keys.map((key) => (
                <kbd key={key} className="al-switcher__kbd">
                  {key}
                </kbd>
              ))}
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
      {!sample ? (
        <p className="al-intake-hint">
          There is no sample course in this copy of the app. Create one in the next step.
        </p>
      ) : null}
      <div className="al-intake-actions">
        {sample ? (
          <button
            type="button"
            className="al-intake-btn"
            data-variant={done ? "secondary" : "primary"}
            onClick={() => {
              if (tourEnabled) {
                startTour(sample);
                return;
              }
              completeOnboardingStep("look-around");
              navigate(`/course/${sample}`);
            }}
          >
            {tourEnabled ? (done ? "Replay the tour" : "Take the tour") : "Open a sample course"}
          </button>
        ) : null}
        {done || !sample ? (
          <button
            type="button"
            className="al-intake-btn"
            data-variant="primary"
            onClick={() => {
              completeOnboardingStep("look-around");
              onContinue();
            }}
          >
            Continue
          </button>
        ) : null}
      </div>
    </>
  );
}
