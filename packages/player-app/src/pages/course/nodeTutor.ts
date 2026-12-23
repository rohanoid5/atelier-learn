import type { CourseManifest, WidgetParamSpec } from "@atelier/schema";
import type {
  NodeTutorCitation,
  NodeTutorResponse,
} from "../../platform/provider";

const QUERY_STOP_WORDS = new Set([
  "what",
  "why",
  "how",
  "when",
  "where",
  "which",
  "does",
  "this",
  "that",
  "with",
  "from",
  "about",
  "into",
  "here",
  "node",
  "explain",
  "tell",
  "should",
  "would",
  "could",
  "have",
  "been",
  "being",
  "they",
  "them",
  "their",
  "there",
  "then",
  "than",
]);

function normalizeToken(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.length > 5 && lower.endsWith("ing")) return lower.slice(0, -3);
  if (lower.length > 4 && lower.endsWith("ed")) return lower.slice(0, -2);
  if (lower.length > 4 && lower.endsWith("es")) return lower.slice(0, -2);
  if (lower.length > 4 && lower.endsWith("s")) return lower.slice(0, -1);
  return lower;
}

function extractQueryTerms(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9_#-]+/)
        .filter((t) => t.length >= 3 && !QUERY_STOP_WORDS.has(t))
        .map(normalizeToken),
    ),
  ];
}

function cleanProseForDisplay(
  markdown: string,
  liveParams: Record<string, number>,
): string {
  return markdown
    .replace(/\{\{scrub:([a-zA-Z0-9_.-]+)\}\}/g, (_m, name: string) => {
      const val = liveParams[name];
      return val !== undefined ? `\`${name}=${val}\`` : `\`${name}\``;
    })
    .replace(/^#{1,4}\s+/gm, "")
    .trim();
}

export interface NodeTutorContext {
  slug: string;
  nodeId: string;
  nodeTitle: string;
  proseParagraphs: string[];
  proseContext: string;
  liveParams: Record<string, number>;
  paramSpecs: Record<string, WidgetParamSpec>;
  citations: NodeTutorCitation[];
}

export function buildNodeTutorContext(
  manifest: CourseManifest,
  nodeId: string,
  liveParams: Record<string, number>,
  paramSpecs: Record<string, WidgetParamSpec>,
): NodeTutorContext {
  const node = manifest.nodes.find((n) => n.id === nodeId);
  const citationById = new Map(manifest.citations.map((c) => [c.id, c]));
  const nodeCitationIds = new Set<string>();
  const proseParagraphs: string[] = [];

  if (node) {
    for (const block of node.blocks) {
      if (block.kind === "prose") {
        for (const cid of block.citationIds) nodeCitationIds.add(cid);
        const parts = block.markdown
          .split(/\n{2,}/)
          .map((p) => cleanProseForDisplay(p, liveParams))
          .filter((p) => p.length > 0);
        proseParagraphs.push(...parts);
      } else if (block.kind === "fault-sandbox") {
        proseParagraphs.push(
          `Sandbox invariant (${block.scenarioTitle}): ${block.assertionsDescription}`,
        );
      } else if (block.kind === "worked-example") {
        proseParagraphs.push(
          `Worked example (${block.title}): ${block.steps.map((s) => `${s.title} — ${s.explanation}`).join(" ")}`,
        );
      } else if (block.kind === "exercise-set") {
        proseParagraphs.push(
          `Exercise bank (${block.title}): ${block.exercises.map((ex) => `[${ex.difficulty}] ${ex.prompt}`).join(" ")}`,
        );
      } else if (block.kind === "design-drill") {
        proseParagraphs.push(
          `Design drill (${block.title}): ${block.scenario}`,
        );
      }
    }
  }

  // Sort citations by authority: tribal-override -> authoritative -> superseded-by-newer
  const authorityRank = (status: string) =>
    status === "tribal-override"
      ? 0
      : status === "authoritative"
        ? 1
        : 2;

  const citations: NodeTutorCitation[] = [...nodeCitationIds]
    .map((id) => citationById.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .sort((a, b) => authorityRank(a.status) - authorityRank(b.status))
    .map((c) => ({
      id: c.id,
      sourceType: c.sourceType,
      title: c.title,
      timestamp: c.timestamp,
      status: c.status,
      conflictNote: c.conflictNote,
    }));

  return {
    slug: manifest.request.slug,
    nodeId,
    nodeTitle: node?.title ?? nodeId,
    proseParagraphs,
    proseContext: proseParagraphs.join("\n\n"),
    liveParams,
    paramSpecs,
    citations,
  };
}

/**
 * Deterministic, citation-grounded explainer for Browser / Static Player mode
 * (and fallback if a Desktop AI call is unavailable). Never hallucinates past
 * a `tribal-override` citation and injects live simulation parameter values.
 */
export function answerNodeQuestionLocally(
  context: NodeTutorContext,
  question: string,
): NodeTutorResponse {
  const qTerms = extractQueryTerms(question);
  const qLower = question.toLowerCase();

  const asksAboutConflict =
    /\b(stale|override|supersed|conflict|old|legacy|policy|why|ban|outage|incident)\b/i.test(
      qLower,
    );
  const asksAboutSim =
    /\b(sim|param|scrub|value|current|slider|rate|capacity|window|alpha|beta|trial|conversion|loss|threshold)\b/i.test(
      qLower,
    );

  const scoredParagraphs = context.proseParagraphs
    .map((para, idx) => {
      const pLower = para.toLowerCase();
      const score = qTerms.reduce(
        (acc, term) => acc + (pLower.includes(term) ? 1 : 0),
        0,
      );
      return { para, idx, score };
    })
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  const topParagraphs = scoredParagraphs
    .filter((p) => p.score > 0)
    .slice(0, 2)
    .map((p) => p.para);

  const selectedProse =
    topParagraphs.length > 0
      ? topParagraphs
      : context.proseParagraphs.slice(0, 1);

  const overrides = context.citations.filter(
    (c) => c.status === "tribal-override",
  );
  const authoritative = context.citations.filter(
    (c) => c.status === "authoritative",
  );
  const superseded = context.citations.filter(
    (c) => c.status === "superseded-by-newer",
  );

  const parts: string[] = [];
  const citedIds: string[] = [];

  if (selectedProse.length > 0) {
    parts.push(selectedProse.join("\n\n"));
  }

  const paramEntries = Object.entries(context.liveParams);
  if (paramEntries.length > 0 && (asksAboutSim || topParagraphs.length === 0)) {
    const formatted = paramEntries
      .map(([k, v]) => {
        const spec = context.paramSpecs[k];
        const unit = spec?.unit ? ` ${spec.unit}` : "";
        return `\`${k}=${v}${unit}\``;
      })
      .join(", ");
    parts.push(`Live simulation state on this node: ${formatted}.`);
  }

  if (overrides.length > 0 && (asksAboutConflict || topParagraphs.length > 0 || parts.length === 0)) {
    const ovr = overrides[0]!;
    citedIds.push(ovr.id);
    const note = ovr.conflictNote ? ` — ${ovr.conflictNote}` : "";
    parts.push(
      `Authoritative override (${ovr.sourceType.toUpperCase()} ${ovr.timestamp.slice(0, 10)}): ${ovr.title}${note}`,
    );
  } else if (authoritative.length > 0) {
    citedIds.push(authoritative[0]!.id);
  }

  if (asksAboutConflict && superseded.length > 0) {
    const stale = superseded[0]!;
    citedIds.push(stale.id);
    parts.push(
      `Superseded reference (${stale.sourceType.toUpperCase()} ${stale.timestamp.slice(0, 10)}): ${stale.title} — do not follow this legacy spec.`,
    );
  }

  if (parts.length === 0) {
    parts.push(
      `This node focuses on "${context.nodeTitle}". Inspect the prose and simulation parameters above, or connect a Desktop Studio AI provider in Settings for open-ended follow-ups.`,
    );
  }

  return {
    reply: parts.join("\n\n"),
    citedIds: [...new Set(citedIds)],
    providerLabel: "Citation-Grounded Node Index",
  };
}
