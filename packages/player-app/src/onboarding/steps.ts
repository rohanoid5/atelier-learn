import { getFlag } from "../flags";
import { isDesktopRuntime } from "../platform/runtime";
import type { OnboardingStepId } from "./onboardingState";

export interface OnboardingStep {
  id: OnboardingStepId;
  title: string;
  summary: string;
  optional?: boolean;
}

const ALL_STEPS: readonly OnboardingStep[] = [
  {
    id: "provider",
    title: "Connect an AI provider",
    summary: "It writes your courses and answers questions while you study.",
  },
  {
    id: "sources",
    title: "Add your own sources",
    summary: "Let courses read your files, docs, and tickets.",
    optional: true,
  },
  {
    id: "look-around",
    title: "Look around",
    summary: "See how a finished course works.",
  },
  {
    id: "create",
    title: "Create your first course",
    summary: "Pick a sprint or a book and a topic.",
  },
];

/** The sources step only appears when compiles in this build can use MCP servers. */
export function onboardingSteps(): OnboardingStep[] {
  const steps = ALL_STEPS.filter(
    (step) => (step.id !== "provider" || isDesktopRuntime()) &&
      (step.id !== "sources" || getFlag("mcp-sources") !== "off"),
  );
  if (getFlag("first-five-minutes") !== "on") return steps;
  return [
    { id: "look-around", title: "Try a lesson", summary: "Predict, experiment and solve a retry problem. No AI setup needed." },
    ...steps.filter((step) => step.id !== "look-around"),
  ];
}
