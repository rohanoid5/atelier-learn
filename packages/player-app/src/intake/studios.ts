import { DesignStudioId, type CourseRequest, type DesignStudio } from "@atelier/schema";
import type { ModeWeights } from "./modes";

export const STUDIO_IDS: readonly DesignStudio[] = DesignStudioId.options;

export interface StudioMeta {
  id: DesignStudio;
  label: string;
  tagline: string;
  pros: string[];
  cons: string[];
  ergonomics: string;
  bestFit: string;
}

export const STUDIO_META: Record<DesignStudio, StudioMeta> = {
  editorial: {
    id: "editorial",
    label: "Editorial Lab",
    tagline: "Serif long-form column with wide frameless simulation breakouts.",
    pros: [
      "Lowest cognitive load for dense reading",
      "Margin sidenotes keep provenance beside the claim",
      "Simulations break out to 1100px without boxing the prose",
    ],
    cons: [
      "Linear scroll hides the concept graph",
      "Fewer keyboard shortcuts for rapid drilling",
    ],
    ergonomics: "Mouse or trackpad, reading pace, one idea per screen.",
    bestFit: "First-principles theory, math & statistics intuition, papers.",
  },
  instrument: {
    id: "instrument",
    label: "Precision Instrument",
    tagline: "High-density split workbench with a collapsible command rail.",
    pros: [
      "Keyboard-first: J/K between nodes, Cmd+K palette",
      "Prose and sandbox side by side, no scrolling between them",
      "Tight telemetry readouts for fault drills",
    ],
    cons: [
      "Dense hairline grid is tiring for long reading",
      "Narrow panes clip wide visualisations",
    ],
    ergonomics: "Keyboard-heavy, split attention, short repeated reps.",
    bestFit: "On-call drills, debugging, CLI and config fluency.",
  },
  spatial: {
    id: "spatial",
    label: "Spatial Studio",
    tagline: "Pan-and-zoom drafting canvas where the concept DAG is the workspace.",
    pros: [
      "See every prerequisite edge at once",
      "Nodes expand in place as architectural sheets",
      "Natural for multi-repo and system-boundary topics",
    ],
    cons: [
      "Pan/zoom adds navigation overhead",
      "Less room for long-form narrative per node",
    ],
    ergonomics: "Trackpad pan/zoom, non-linear exploration, big screens.",
    bestFit: "Distributed-system architecture, multi-repo onboarding.",
  },
};

export interface StudioRecommendation {
  studio: DesignStudio;
  reason: string;
}

type SourceScope = Pick<CourseRequest["sources"], "githubRepos" | "confluenceSpaces">;

export function recommendStudio(
  weights: ModeWeights,
  sources: SourceScope,
): StudioRecommendation {
  const repos = sources.githubRepos.length;
  const spaces = sources.confluenceSpaces.length;
  if (repos >= 2 || (repos >= 1 && spaces >= 2)) {
    return {
      studio: "spatial",
      reason: `${repos} repo${repos === 1 ? "" : "s"} in scope — an architecture map beats a linear read.`,
    };
  }

  const drill = weights["deliberate-practice"] + weights["real-world-practice"];
  const explore = weights.explorable + weights["teach-back"];
  if (drill > explore) {
    return {
      studio: "instrument",
      reason: `${drill}% drill weight (deliberate practice + real-world practice) suits a keyboard workbench.`,
    };
  }
  return {
    studio: "editorial",
    reason: `${explore}% explore weight (explorable + teach-back) suits long-form prose with breakouts.`,
  };
}
