import { ConceptNodeSchema } from "@atelier/schema";
import { describe, expect, it } from "vitest";
import {
  MODE_IDS,
  MODE_PRESETS,
  normalizeWeights,
  setModeWeight,
  sumWeights,
  type ModeWeights,
} from "./modes";
import { EMPTY_DRAFT, buildCourseRequest, loadDraft, validateCourseRequest, withTopic } from "./request";
import { slugify } from "./slug";
import { recommendStudio } from "./studios";

const NO_SOURCES = { githubRepos: [], confluenceSpaces: [] };

describe("slugify", () => {
  it("produces schema-safe slugs", () => {
    expect(slugify("  Kafka Consumer-Group Rebalancing!! ")).toBe("kafka-consumer-group-rebalancing");
    expect(slugify("Café & Crème Brûlée")).toBe("cafe-and-creme-brulee");
    expect(slugify("---")).toBe("");
    expect(slugify("a".repeat(80) + " b")).toMatch(/^a{60}$/);
  });

  it("stops following the topic once the slug was edited", () => {
    const auto = withTopic(EMPTY_DRAFT, "Raft Consensus");
    expect(auto.slug).toBe("raft-consensus");
    const pinned = withTopic({ ...auto, slug: "my-raft", slugEdited: true }, "Raft Consensus Deep Dive");
    expect(pinned.slug).toBe("my-raft");
  });
});

describe("mode weights", () => {
  it("presets each sum to 100", () => {
    for (const p of MODE_PRESETS) expect(sumWeights(p.weights)).toBe(100);
  });

  it("normalizes arbitrary and all-zero weights to integers totalling 100", () => {
    const zero = Object.fromEntries(MODE_IDS.map((m) => [m, 0])) as ModeWeights;
    const even = normalizeWeights(zero);
    expect(sumWeights(even)).toBe(100);
    expect(Math.max(...Object.values(even)) - Math.min(...Object.values(even))).toBeLessThanOrEqual(1);

    const thirds = normalizeWeights({ explorable: 1, "teach-back": 1, "real-world-practice": 1 });
    expect(sumWeights(thirds)).toBe(100);
    expect(thirds["active-recall"]).toBe(0);
  });

  it("pins one slider and redistributes the rest proportionally", () => {
    const base = MODE_PRESETS[0]!.weights;
    const next = setModeWeight(base, "explorable", 50);
    expect(next.explorable).toBe(50);
    expect(sumWeights(next)).toBe(100);
    expect(next["deliberate-practice"]).toBeGreaterThan(next["skip-what-you-know"]);

    const maxed = setModeWeight(base, "teach-back", 100);
    expect(sumWeights(maxed)).toBe(100);
    const back = setModeWeight(maxed, "teach-back", 40);
    expect(sumWeights(back)).toBe(100);
    expect(back.explorable).toBe(12);
  });
});

describe("recommendStudio", () => {
  const on = (id: string) => MODE_PRESETS.find((p) => p.id === id)!.weights;

  it("maps drill-heavy mixes to Instrument and explore-heavy mixes to Editorial", () => {
    expect(recommendStudio(on("on-call"), NO_SOURCES).studio).toBe("instrument");
    expect(recommendStudio(on("visual-deep-dive"), NO_SOURCES).studio).toBe("editorial");
  });

  it("prefers Spatial when the scope spans multiple repos", () => {
    const multiRepo = { githubRepos: ["acme/api", "acme/web"], confluenceSpaces: [] };
    expect(recommendStudio(on("on-call"), multiRepo).studio).toBe("spatial");
  });
});

describe("buildCourseRequest", () => {
  it("emits a request that passes CourseRequestSchema including studio fields", () => {
    const draft = { ...withTopic(EMPTY_DRAFT, "Raft Consensus"), preferredStudio: "spatial" as const };
    const result = validateCourseRequest(buildCourseRequest(draft));
    expect(result.ok).toBe(true);
    expect(result.request?.preferredStudio).toBe("spatial");
    expect(result.request?.allowDynamicStudioSwitch).toBe(true);
  });

  it("rejects short topics and weights that do not sum to 100", () => {
    const bad = buildCourseRequest(withTopic(EMPTY_DRAFT, "ab"));
    expect(validateCourseRequest(bad).issues.map((i) => i.path)).toContain("topic");

    const skewed = { ...buildCourseRequest(withTopic(EMPTY_DRAFT, "Raft")), modeWeights: { explorable: 90 } };
    expect(validateCourseRequest(skewed).issues[0]?.path).toBe("modeWeights");
  });
});

describe("legacy learning mode names", () => {
  const legacyWeights = { ultralearning: 30, "make-it-stick": 50, "bloom-2sigma": 20 };
  const currentWeights = {
    "real-world-practice": 30,
    "active-recall": 50,
    "skip-what-you-know": 20,
  };

  it("upgrades saved requests and unfinished drafts", () => {
    const saved = {
      ...buildCourseRequest(withTopic(EMPTY_DRAFT, "Raft Consensus")),
      modeWeights: legacyWeights,
    };
    expect(validateCourseRequest(saved).request?.modeWeights).toEqual(currentWeights);

    window.localStorage.setItem(
      "atelier.intakeDraft",
      JSON.stringify({ topic: "Raft Consensus", weights: { ...legacyWeights, explorable: 0, "teach-back": 0, "deliberate-practice": 0 } }),
    );
    const weights = loadDraft().weights;
    window.localStorage.removeItem("atelier.intakeDraft");
    expect(weights).toEqual({
      ...currentWeights,
      explorable: 0,
      "teach-back": 0,
      "deliberate-practice": 0,
    });
  });

  it("upgrades lesson modes and block kinds, and still rejects unknown ones", () => {
    const node = {
      id: "n1",
      title: "Node",
      dayIndex: 1,
      estimatedMinutes: 10,
      prerequisites: [],
      activeModes: ["make-it-stick", "teach-back"],
      position: { x: 0, y: 0 },
      blocks: [
        {
          kind: "interactive-widget",
          modeOrigin: "ultralearning",
          widgetComponent: "Sim",
          caption: "",
          initialParams: {},
        },
        {
          kind: "feynman-challenger",
          modeOrigin: "teach-back",
          persona: "SRE",
          openingChallenge: "Why?",
          edgeCaseProbes: ["a", "b"],
          rubricKeyPoints: ["a", "b"],
        },
        { kind: "worked-example", title: "No mode", steps: [{ title: "s", explanation: "e" }] },
      ],
    };
    const parsed = ConceptNodeSchema.parse(node);
    expect(parsed.activeModes).toEqual(["active-recall", "teach-back"]);
    expect(parsed.blocks[0]).toMatchObject({ modeOrigin: "real-world-practice" });
    expect(parsed.blocks[1]?.kind).toBe("teach-back-challenge");
    expect(ConceptNodeSchema.safeParse({ ...node, activeModes: ["osmosis"] }).success).toBe(false);
  });
});
