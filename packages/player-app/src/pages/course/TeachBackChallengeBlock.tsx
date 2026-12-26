import React, { useMemo, useState } from "react";
import type { CourseManifest } from "@atelier/schema";
import { InlineFormattedText } from "@atelier/ui-primitives";
import { getAiProviderAdapter, isDesktopRuntime } from "../../platform";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import type { TeachBackTurnEntry } from "../../runtime/persistence";

type TeachBackBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "teach-back-challenge" }
>;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "when",
  "what",
  "how",
  "why",
  "your",
  "about",
  "each",
  "mentions",
  "explains",
  "describes",
  "covers",
  "justifies",
  "contrasts",
  "against",
  "between",
  "under",
  "without",
]);

function normalizeConceptTerm(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.length > 5 && lower.endsWith("ing")) return lower.slice(0, -3);
  if (lower.length > 4 && lower.endsWith("ed")) return lower.slice(0, -2);
  if (lower.length > 4 && lower.endsWith("es")) return lower.slice(0, -2);
  if (lower.length > 4 && lower.endsWith("s")) return lower.slice(0, -1);
  return lower;
}

function extractKeyTerms(point: string): Array<{ raw: string; stem: string }> {
  const seen = new Set<string>();
  const out: Array<{ raw: string; stem: string }> = [];
  for (const token of point.toLowerCase().split(/[^a-z0-9_#-]+/)) {
    if (token.length < 3 || STOP_WORDS.has(token)) continue;
    const stem = normalizeConceptTerm(token);
    if (stem.length < 3 || seen.has(stem)) continue;
    seen.add(stem);
    out.push({ raw: token, stem });
  }
  return out;
}

export interface StaticRubricScanItem {
  index: number;
  point: string;
  matchedTerms: string[];
  missingTerms: string[];
  status: "covered" | "partial" | "missing";
  covered: boolean;
  followUpHint?: string;
}

export function evaluateStaticSelfCheck(
  explanation: string,
  probeResponses: Record<number, string>,
  rubricKeyPoints: string[],
  edgeCaseProbes: string[] = [],
): StaticRubricScanItem[] {
  const combinedText = `${explanation} ${Object.values(probeResponses).join(" ")}`.toLowerCase();
  const combinedStems = new Set(
    combinedText
      .split(/[^a-z0-9_#-]+/)
      .filter((t) => t.length >= 3)
      .map(normalizeConceptTerm),
  );

  return rubricKeyPoints.map((point, index) => {
    const terms = extractKeyTerms(point);
    const matchedTerms: string[] = [];
    const missingTerms: string[] = [];
    for (const term of terms) {
      if (
        combinedStems.has(term.stem) ||
        combinedText.includes(term.raw) ||
        combinedText.includes(term.stem)
      ) {
        matchedTerms.push(term.raw);
      } else {
        missingTerms.push(term.raw);
      }
    }

    const ratio = terms.length > 0 ? matchedTerms.length / terms.length : 0;
    const covered =
      terms.length > 0 &&
      (matchedTerms.length >= Math.min(2, terms.length) || ratio >= 0.45);
    const status: StaticRubricScanItem["status"] = covered
      ? "covered"
      : matchedTerms.length > 0
        ? "partial"
        : "missing";

    let followUpHint: string | undefined;
    if (!covered) {
      const missingPreview = missingTerms.slice(0, 3).join(", ");
      const matchingProbe = edgeCaseProbes.find((probe) => {
        const pLower = probe.toLowerCase();
        return missingTerms.some((mt) => pLower.includes(mt));
      });
      if (matchingProbe) {
        followUpHint = `Try addressing (${missingPreview}) — see probe: "${matchingProbe.slice(0, 110)}${matchingProbe.length > 110 ? "…" : ""}"`;
      } else if (missingPreview) {
        followUpHint = `Strengthen your explanation by explicitly connecting: ${missingPreview}.`;
      }
    }

    return {
      index,
      point,
      matchedTerms,
      missingTerms,
      status,
      covered,
      followUpHint,
    };
  });
}

export function TeachBackChallengeBlock({
  nodeId,
  blockKey,
  block,
}: {
  nodeId: string;
  blockKey: string;
  block: TeachBackBlockData;
}) {
  const { manifest, getTeachBackState, setTeachBackState } = useCourseRuntime();
  const state = getTeachBackState(blockKey);
  const desktopRuntime = isDesktopRuntime();
  const [selfCheckRun, setSelfCheckRun] = useState(false);
  const [turnInput, setTurnInput] = useState("");
  const [sendingTurn, setSendingTurn] = useState(false);
  const [turnError, setTurnError] = useState<string | null>(null);

  const transcript: TeachBackTurnEntry[] = state.transcript ?? [];
  const nodeTitle =
    manifest.nodes.find((n) => n.id === nodeId)?.title ?? nodeId;

  const checkedSet = new Set(state.checkedRubricIndices);
  const rubricTotal = block.rubricKeyPoints.length;
  const rubricChecked = checkedSet.size;
  const explanationReady =
    state.explanation.trim().length > 0 || transcript.length > 0;
  const isComplete = explanationReady && rubricChecked >= rubricTotal;

  const selfCheckResults = useMemo(
    () =>
      evaluateStaticSelfCheck(
        state.explanation,
        state.probeResponses,
        block.rubricKeyPoints,
        block.edgeCaseProbes,
      ),
    [
      block.edgeCaseProbes,
      block.rubricKeyPoints,
      state.explanation,
      state.probeResponses,
    ],
  );

  const applyDetectedRubricPoints = () => {
    const merged = new Set(state.checkedRubricIndices);
    for (const item of selfCheckResults) {
      if (item.covered) merged.add(item.index);
    }
    setTeachBackState(nodeId, blockKey, {
      ...state,
      checkedRubricIndices: [...merged].sort((a, b) => a - b),
    });
  };

  const toggleRubricPoint = (idx: number) => {
    const next = new Set(state.checkedRubricIndices);
    if (next.has(idx)) {
      next.delete(idx);
    } else {
      next.add(idx);
    }
    setTeachBackState(nodeId, blockKey, {
      ...state,
      checkedRubricIndices: [...next].sort((a, b) => a - b),
    });
  };

  const revealNextProbe = () => {
    setTeachBackState(nodeId, blockKey, {
      ...state,
      revealedProbes: Math.min(block.edgeCaseProbes.length, state.revealedProbes + 1),
    });
  };

  const sendLiveTurn = async () => {
    const draftMessage = (
      transcript.length === 0 && !turnInput.trim()
        ? state.explanation
        : turnInput
    ).trim();
    if (!draftMessage || sendingTurn) return;

    setSendingTurn(true);
    setTurnError(null);
    const nowIso = new Date().toISOString();
    const historyForModel = transcript.map((entry) => ({
      role: entry.role,
      content: entry.content,
    }));

    try {
      const res = await getAiProviderAdapter().sendTeachBackTurn({
        slug: manifest.request.slug,
        nodeId,
        nodeTitle,
        persona: block.persona,
        openingChallenge: block.openingChallenge,
        edgeCaseProbes: block.edgeCaseProbes,
        rubricKeyPoints: block.rubricKeyPoints,
        history: historyForModel,
        userMessage: draftMessage,
      });

      const mergedRubric = new Set(state.checkedRubricIndices);
      for (const idx of res.coveredRubricIndices) {
        if (idx >= 0 && idx < block.rubricKeyPoints.length) {
          mergedRubric.add(idx);
        }
      }

      const nextTranscript: TeachBackTurnEntry[] = [
        ...transcript,
        {
          role: "user",
          content: draftMessage,
          timestamp: nowIso,
        },
        {
          role: "assistant",
          content: res.reply,
          timestamp: new Date().toISOString(),
          providerLabel: res.providerLabel,
        },
      ];

      setTeachBackState(nodeId, blockKey, {
        ...state,
        explanation:
          state.explanation.trim().length > 0 ? state.explanation : draftMessage,
        checkedRubricIndices: [...mergedRubric].sort((a, b) => a - b),
        transcript: nextTranscript,
      });
      setTurnInput("");
    } catch (err) {
      setTurnError(err instanceof Error ? err.message : String(err));
    } finally {
      setSendingTurn(false);
    }
  };

  const visibleProbes = block.edgeCaseProbes.slice(
    0,
    Math.max(1, state.revealedProbes),
  );

  return (
    <section
      className="al-teachback"
      data-runtime={desktopRuntime ? "desktop" : "static-self-check"}
      aria-label={`Teach-back challenge: ${block.persona}`}
    >
      <div className="al-teachback__head">
        <div>
          <span className="al-teachback__eyebrow">
            {desktopRuntime
              ? "TEACH-BACK CHALLENGE · DESKTOP STUDIO"
              : "TEACH-BACK · STATIC SOCRATIC SELF-CHECK"}
          </span>
          <h3 className="al-teachback__persona">{block.persona}</h3>
        </div>
        <span
          className="al-teachback__status"
          data-complete={isComplete ? "true" : "false"}
        >
          RUBRIC {String(rubricChecked).padStart(2, "0")}/
          {String(rubricTotal).padStart(2, "0")}
          {isComplete ? " · VERIFIED" : ""}
        </span>
      </div>

      {!desktopRuntime ? (
        <p
          className="al-teachback__fallback-notice"
          data-testid="teach-back-static-fallback"
        >
          <strong>Static Socratic Self-Check</strong> — No live Desktop Studio
          runtime detected. Draft your explanation, work through each edge-case
          probe below, and verify every rubric invariant locally.
        </p>
      ) : null}

      <blockquote className="al-teachback__challenge">
        “<InlineFormattedText text={block.openingChallenge} />”
      </blockquote>

      <div className="al-teachback__field">
        <label htmlFor={`teach-back-${blockKey}`} className="al-teachback__label">
          Your plain-language explanation
        </label>
        <textarea
          id={`teach-back-${blockKey}`}
          className="al-teachback__textarea"
          rows={4}
          placeholder="Explain the mechanism in your own words without hiding behind jargon…"
          value={state.explanation}
          onChange={(e) =>
            setTeachBackState(nodeId, blockKey, {
              ...state,
              explanation: e.target.value,
            })
          }
        />
      </div>

      {desktopRuntime ? (
        <div
          className="al-teachback__live"
          data-testid="teach-back-live-thread"
          aria-label="Live Socratic dialogue"
        >
          <div className="al-teachback__subhead">
            <span>
              LIVE SOCRATIC DIALOGUE ({String(Math.floor(transcript.length / 2)).padStart(2, "0")}{" "}
              TURN{Math.floor(transcript.length / 2) === 1 ? "" : "S"})
            </span>
            {transcript.length > 0 ? (
              <button
                type="button"
                className="al-course-btn"
                disabled={sendingTurn}
                onClick={() =>
                  setTeachBackState(nodeId, blockKey, {
                    ...state,
                    transcript: [],
                  })
                }
              >
                Reset thread
              </button>
            ) : null}
          </div>

          {transcript.length > 0 ? (
            <ol className="al-teachback__turns">
              {transcript.map((entry, idx) => (
                <li
                  key={`${entry.timestamp}-${idx}`}
                  className="al-teachback__turn"
                  data-role={entry.role}
                >
                  <div className="al-teachback__turn-meta">
                    <span>
                      {entry.role === "assistant" ? block.persona : "You"}
                    </span>
                    {entry.providerLabel ? (
                      <span className="al-teachback__turn-provider">
                        {entry.providerLabel}
                      </span>
                    ) : null}
                  </div>
                  <div className="al-teachback__turn-body">
                    <InlineFormattedText text={entry.content} blockifyCode />
                  </div>
                </li>
              ))}
            </ol>
          ) : null}

          <div className="al-teachback__composer">
            <textarea
              aria-label="Live Socratic reply"
              className="al-teachback__probe-input"
              rows={2}
              placeholder={
                transcript.length === 0
                  ? "Write a follow-up or click Send Socratic Reply to challenge your explanation above…"
                  : `Respond to ${block.persona}…`
              }
              value={turnInput}
              onChange={(e) => setTurnInput(e.target.value)}
            />
            <div className="al-teachback__composer-actions">
              <button
                type="button"
                className="al-course-btn"
                disabled={
                  sendingTurn ||
                  (!turnInput.trim() &&
                    !(transcript.length === 0 && state.explanation.trim()))
                }
                onClick={() => void sendLiveTurn()}
              >
                {sendingTurn ? "Challenging…" : "Send Socratic Reply"}
              </button>
            </div>
          </div>

          {turnError ? (
            <div className="al-teachback__error" role="alert">
              {turnError}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="al-teachback__probes">
        <div className="al-teachback__subhead">
          <span>
            EDGE-CASE PROBES ({visibleProbes.length}/{block.edgeCaseProbes.length})
          </span>
          {visibleProbes.length < block.edgeCaseProbes.length ? (
            <button
              type="button"
              className="al-course-btn"
              onClick={revealNextProbe}
            >
              Next Probe ({visibleProbes.length + 1}/{block.edgeCaseProbes.length})
            </button>
          ) : null}
        </div>

        <ol className="al-teachback__probe-list">
          {visibleProbes.map((probe, idx) => (
            <li key={probe} className="al-teachback__probe-item">
              <div className="al-teachback__probe-q">
                <span className="al-teachback__probe-num">
                  P{String(idx + 1).padStart(2, "0")}
                </span>
                <span>
                  <InlineFormattedText text={probe} />
                </span>
              </div>
              <textarea
                aria-label={`Response to probe ${idx + 1}`}
                className="al-teachback__probe-input"
                rows={2}
                placeholder="Address this edge case…"
                value={state.probeResponses[idx] ?? ""}
                onChange={(e) =>
                  setTeachBackState(nodeId, blockKey, {
                    ...state,
                    probeResponses: {
                      ...state.probeResponses,
                      [idx]: e.target.value,
                    },
                  })
                }
              />
            </li>
          ))}
        </ol>
      </div>

      <div className="al-teachback__rubric">
        <div className="al-teachback__subhead">
          <span>SELF-AUDIT RUBRIC</span>
          {!desktopRuntime ? (
            <button
              type="button"
              className="al-course-btn"
              disabled={!explanationReady}
              onClick={() => setSelfCheckRun(true)}
            >
              Run Socratic Self-Check
            </button>
          ) : (
            <span>Check each key point covered in your response</span>
          )}
        </div>

        {!desktopRuntime && selfCheckRun ? (
          <div
            className="al-teachback__selfcheck"
            role="status"
            aria-live="polite"
            data-testid="teach-back-selfcheck-summary"
          >
            <span>
              Coverage scan:{" "}
              {String(selfCheckResults.filter((r) => r.covered).length).padStart(
                2,
                "0",
              )}
              /{String(rubricTotal).padStart(2, "0")} rubric checkpoints detected
              {selfCheckResults.some((r) => r.status === "partial")
                ? ` · ${selfCheckResults.filter((r) => r.status === "partial").length} partial`
                : ""}
              {selfCheckResults.some((r) => r.status === "missing")
                ? ` · ${selfCheckResults.filter((r) => r.status === "missing").length} missing`
                : ""}
              {selfCheckResults.every((r) => r.covered)
                ? " — strong synthesis!"
                : ""}
            </span>
            {selfCheckResults.some(
              (r) => r.covered && !checkedSet.has(r.index),
            ) ? (
              <button
                type="button"
                className="al-course-btn"
                onClick={applyDetectedRubricPoints}
              >
                Check detected
              </button>
            ) : null}
          </div>
        ) : null}

        <ul className="al-teachback__rubric-list">
          {block.rubricKeyPoints.map((point, idx) => {
            const checked = checkedSet.has(idx);
            const scan = selfCheckResults[idx];
            return (
              <li key={point} className="al-teachback__rubric-item">
                <label className="al-teachback__rubric-label">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRubricPoint(idx)}
                  />
                  <span>
                    <InlineFormattedText text={point} />
                  </span>
                  {!desktopRuntime && selfCheckRun && scan ? (
                    <span
                      className="al-teachback__scan-tag"
                      data-covered={scan.covered ? "true" : "false"}
                      data-status={scan.status}
                    >
                      {scan.status === "covered"
                        ? "DETECTED"
                        : scan.status === "partial"
                          ? "PARTIAL"
                          : "MISSING"}
                    </span>
                  ) : null}
                </label>
                {!desktopRuntime &&
                selfCheckRun &&
                scan &&
                !scan.covered &&
                scan.followUpHint ? (
                  <p className="al-teachback__scan-hint">{scan.followUpHint}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
