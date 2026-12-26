import { describe, expect, it } from "vitest";
import type { BookBlueprint } from "@atelier/schema";
import bookFixture from "../../../schema/fixtures/retrieval-foundations/book.json";
import { buildLearnerContext, chapterToPrecompile } from "./bookRuntime";
import {
  createEmptyCourseState,
  normalizeCourseState,
  type PersistedCourseState,
} from "./persistence";

const book = bookFixture as BookBlueprint;
const INDEX = "ch-01-lexical-search::inverted-index";
const BM25 = "ch-01-lexical-search::bm25-scoring";

function stateWith(patch: Partial<PersistedCourseState>): PersistedCourseState {
  return { ...createEmptyCourseState("retrieval-foundations"), ...patch };
}

describe("book runtime", () => {
  it("reports weak spots and mastered concepts from earlier chapters only", () => {
    const state = stateWith({
      mastery: { [INDEX]: "mastered", [BM25]: "mastered", "ch-02-dense-retrieval::ann-indexes": "mastered" },
      sandboxDrafts: {
        [`${BM25}::2`]: {
          code: "{}",
          revealedHints: 0,
          runCount: 1,
          results: [{ id: "b", label: "b", passed: false, message: "" }],
        },
      },
      learnerProfile: {
        masteredConcepts: ["Tokenization"],
        misconceptions: ["Higher k1 always ranks better"],
        explanationDepth: "concise",
      },
    });

    expect(buildLearnerContext(book, "ch-02-dense-retrieval", state)).toEqual({
      learnerProfile: {
        masteredConcepts: ["Tokenization", "The Inverted Index"],
        misconceptions: ["Higher k1 always ranks better"],
        explanationDepth: "concise",
      },
      priorChapters: [
        {
          chapterId: "ch-01-lexical-search",
          title: "Lexical Search",
          masteryPercent: 100,
          weakSpots: [{ lesson: "BM25 Scoring", reason: "Sandbox still failing" }],
        },
      ],
    });
    expect(buildLearnerContext(book, "ch-01-lexical-search", state).priorChapters).toEqual([]);
  });

  it("offers the next chapter from 70% mastery, and only while it is uncompiled", () => {
    const at = (mastery: PersistedCourseState["mastery"], source = book) =>
      chapterToPrecompile(source, "ch-01-lexical-search", mastery)?.id;
    expect(at({ [INDEX]: "mastered" })).toBeUndefined();
    expect(at({ [INDEX]: "mastered", [BM25]: "pre-mastered" })).toBe("ch-02-dense-retrieval");

    const compiled: BookBlueprint = {
      ...book,
      chapters: book.chapters.map((c) => ({ ...c, status: "ready" as const })),
    };
    expect(at({ [INDEX]: "mastered", [BM25]: "mastered" }, compiled)).toBeUndefined();
  });

  it("upgrades state saved before books existed and drops unrenderable bonus blocks", () => {
    const upgraded = normalizeCourseState("old", {
      mastery: { a: "mastered" },
      savedBonusBlocks: {
        "ch::l": [{ kind: "prose", markdown: "Extra practice" }, { kind: "unknown" }],
        "ch::m": "not a list",
      },
      learnerProfile: { explanationDepth: "extreme", misconceptions: ["x", 4] },
    });
    expect(upgraded.savedBonusBlocks).toEqual({
      "ch::l": [{ kind: "prose", markdown: "Extra practice", citationIds: [] }],
    });
    expect(upgraded.learnerProfile).toEqual({
      masteredConcepts: [],
      misconceptions: ["x"],
      explanationDepth: "balanced",
    });
    expect(upgraded.chapterCalibration).toEqual({});
  });

  it("keeps teach-back answers and saved practice stored under their old names", () => {
    const draft = { explanation: "Because…", probeResponses: {}, checkedRubricIndices: [0], revealedProbes: 1 };
    const state = normalizeCourseState("old", {
      feynmanDrafts: { "n1:0": draft },
      savedBonusBlocks: {
        n1: [
          {
            kind: "retrieval-gate",
            modeOrigin: "make-it-stick",
            timing: "pre-test",
            prompt: "?",
            options: [],
            correctOptionId: "a",
          },
        ],
      },
    });
    expect(state.teachBackDrafts).toEqual({ "n1:0": draft });
    expect(state).not.toHaveProperty("feynmanDrafts");
    expect(state.savedBonusBlocks.n1?.[0]).toMatchObject({ modeOrigin: "active-recall" });
  });
});
