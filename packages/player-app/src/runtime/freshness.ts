import type { CourseManifest } from "@atelier/schema";

export type CitationDriftStatus =
  | "fresh"
  | "override-active"
  | "superseded"
  | "aging";

export interface LocalFileUpdate {
  path: string;
  modifiedAt: string;
  sizeBytes: number;
}

export interface CitationFreshnessItem {
  id: string;
  title: string;
  sourceType: CourseManifest["citations"][number]["sourceType"];
  status: CourseManifest["citations"][number]["status"];
  timestamp: string;
  ageDays: number;
  driftStatus: CitationDriftStatus;
  affectedNodeIds: string[];
  detail: string;
}

export interface CourseFreshnessReport {
  slug: string;
  compiledAt: string;
  checkedAt: string;
  driftedCount: number;
  supersededCount: number;
  agingCount: number;
  localFileUpdates: LocalFileUpdate[];
  affectedNodeIds: string[];
  items: CitationFreshnessItem[];
}

const MS_PER_DAY = 86_400_000;
const AGING_THRESHOLD_DAYS = 180;

export function analyzeCourseFreshness(
  manifest: CourseManifest,
  localFileUpdates: LocalFileUpdate[] = [],
  nowMs: number = Date.now(),
): CourseFreshnessReport {
  const nodesByCitation = new Map<string, string[]>();
  for (const node of manifest.nodes) {
    const citedInNode = new Set<string>();
    for (const block of node.blocks) {
      if (block.kind === "prose") {
        for (const cid of block.citationIds) {
          citedInNode.add(cid);
        }
      }
    }
    for (const cid of citedInNode) {
      const list = nodesByCitation.get(cid) ?? [];
      list.push(node.id);
      nodesByCitation.set(cid, list);
    }
  }

  const items: CitationFreshnessItem[] = [];
  const affectedNodeSet = new Set<string>();
  let supersededCount = 0;
  let agingCount = 0;

  for (const citation of manifest.citations) {
    const tsMs = Date.parse(citation.timestamp);
    const ageDays = Number.isFinite(tsMs)
      ? Math.max(0, Math.floor((nowMs - tsMs) / MS_PER_DAY))
      : 0;
    const affectedNodeIds = nodesByCitation.get(citation.id) ?? [];

    let driftStatus: CitationDriftStatus = "fresh";
    let detail = `Verified (${ageDays}d old).`;

    if (citation.status === "superseded-by-newer") {
      driftStatus = "superseded";
      supersededCount += 1;
      detail =
        citation.conflictNote ??
        "Superseded by a newer authoritative or tribal-override source.";
    } else if (citation.status === "tribal-override") {
      driftStatus = "override-active";
      detail =
        citation.conflictNote ??
        `Active tribal override (${ageDays}d old) — re-verify periodically against newer incidents or PRs.`;
    } else if (ageDays >= AGING_THRESHOLD_DAYS) {
      driftStatus = "aging";
      agingCount += 1;
      detail = `Citation is ${ageDays} days old (> ${AGING_THRESHOLD_DAYS}d threshold) — check for newer docs or PRs.`;
      for (const nid of affectedNodeIds) affectedNodeSet.add(nid);
    }

    items.push({
      id: citation.id,
      title: citation.title,
      sourceType: citation.sourceType,
      status: citation.status,
      timestamp: citation.timestamp,
      ageDays,
      driftStatus,
      affectedNodeIds,
      detail,
    });
  }

  if (localFileUpdates.length > 0) {
    for (const node of manifest.nodes) {
      if (!node.prunedByTimeBudget) {
        affectedNodeSet.add(node.id);
      }
    }
  }

  const driftedCount = agingCount + localFileUpdates.length;

  return {
    slug: manifest.request.slug,
    compiledAt: manifest.compiledAt,
    checkedAt: new Date(nowMs).toISOString(),
    driftedCount,
    supersededCount,
    agingCount,
    localFileUpdates,
    affectedNodeIds: [...affectedNodeSet],
    items,
  };
}

export function buildIncrementalRecompileCommand(
  slug: string,
  nodeIds: string[] = [],
): string {
  if (nodeIds.length === 0) {
    return `@curriculum-compiler Re-sync sources and recompile courses/${slug}/request.json`;
  }
  return `@curriculum-compiler Re-sync sources and recompile nodes [${nodeIds.join(", ")}] in courses/${slug}/manifest.json`;
}
