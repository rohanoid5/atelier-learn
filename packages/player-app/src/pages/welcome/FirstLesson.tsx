import { useState } from "react";
import { ParameterBar, SimulationFrame } from "@atelier/ui-primitives";
import { completeOnboardingStep } from "../../onboarding/onboardingState";
import { BackoffPlot, totalBackoffMs } from "../new/SampleLessonCard";

const predictions = [
  { ms: 300, feedback: "That would be three equal waits. Each new wait is twice the previous one." },
  { ms: 400, feedback: "That’s the last wait. The two earlier waits also count." },
  { ms: 700, feedback: "Exactly. You added all three waits." },
];

export function FirstLesson({ onContinue }: { onContinue: () => void }) {
  const [prediction, setPrediction] = useState<typeof predictions[number] | null>(null);
  const [retries, setRetries] = useState(3);
  const [checked, setChecked] = useState(false);
  const wait = totalBackoffMs(100, retries);
  const over = wait > 2000;
  const solved = !over && totalBackoffMs(100, retries + 1) > 2000;

  return (
    <div className="al-first-lesson al-tabular">
      <p className="al-intake__kicker">One minute · Exponential backoff</p>
      <p>
        A request fails. Your app waits 100 ms before retrying, then doubles
        the wait each time. How much time does it spend waiting for three retries?
      </p>
      <div className="al-intake-actions" role="group" aria-label="Predict the total wait">
        {predictions.map((option) => (
          <button
            type="button"
            className="al-intake-btn"
            data-variant={prediction === option ? "primary" : "secondary"}
            key={option.ms}
            aria-pressed={prediction === option}
            onClick={() => setPrediction(option)}
          >
            {option.ms} ms
          </button>
        ))}
      </div>
      {prediction && (
        <>
          <p role="status">
            {prediction.feedback} <strong>100 + 200 + 400 = 700 ms.</strong>
          </p>
          <p>Now fit as many retries as you can into a 2,000 ms wait budget. Move the slider to test your idea.</p>
          <SimulationFrame
            breakout={false}
            title="Wait before each retry"
            subtitle="Milliseconds · each step doubles the delay"
            onReset={() => { setRetries(3); setChecked(false); }}
            controls={
              <ParameterBar
                parameters={[{
                  id: "retries", label: "Retries", value: retries, min: 1, max: 8, step: 1,
                  showSlider: true,
                  onChange: (value) => { setRetries(value); setChecked(false); },
                }]}
                readouts={[{ label: "Total wait", value: `${wait.toLocaleString()} ms` }]}
              />
            }
          >
            <BackoffPlot baseDelayMs={100} maxRetries={retries} />
          </SimulationFrame>
          <div className="al-intake-actions">
            <button
              type="button"
              className="al-intake-btn"
              data-variant="primary"
              onClick={() => {
                if (checked && solved) {
                  onContinue();
                  return;
                }
                setChecked(true);
                if (solved) completeOnboardingStep("look-around");
              }}
            >
              {checked && solved ? "Continue setup" : "Check my answer"}
            </button>
            {checked && solved && (
              <button type="button" className="al-link-btn"
                onClick={() => { setPrediction(null); setRetries(3); setChecked(false); }}>
                Try again
              </button>
            )}
          </div>
          <div role="status" className={checked && solved ? "al-welcome__ok" : undefined}>
            {checked && (solved
              ? "Four retries fit: 1,500 ms total. A fifth retry adds 1,600 ms, taking you to 3,100 ms."
              : over
                ? `That's ${(wait - 2000).toLocaleString()} ms over budget. Try fewer retries.`
                : `You have ${(2000 - wait).toLocaleString()} ms left. Try adding a retry.`)}
          </div>
        </>
      )}
    </div>
  );
}
