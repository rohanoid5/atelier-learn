import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CourseManifestSchema,
  CourseRequestSchema,
  type CourseManifest,
} from "@atelier/schema";

export interface ValidationIssue {
  scope: string;
  message: string;
}

const ARBITRARY_TAILWIND_HEX_RE =
  /\b(?:bg|text|border|ring|fill|stroke|from|to|via)-\[#[0-9a-fA-F]{3,8}\]/g;

const RAW_HEX_IN_TSX_STYLE_RE =
  /(?:color|background|backgroundColor|borderColor|fill|stroke)\s*[:=]\s*["']#[0-9a-fA-F]{3,8}["']/g;

function detectPrerequisiteCycle(nodes: CourseManifest["nodes"]): string[] | null {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const visiting = new Set<string>();
  const visited = new Set<string>();

  function dfs(id: string, stack: string[]): string[] | null {
    if (visiting.has(id)) {
      const idx = stack.indexOf(id);
      return [...stack.slice(idx), id];
    }
    if (visited.has(id)) return null;

    visiting.add(id);
    const node = byId.get(id);
    if (node) {
      for (const prereq of node.prerequisites) {
        const cycle = dfs(prereq, [...stack, id]);
        if (cycle) return cycle;
      }
    }
    visiting.delete(id);
    visited.add(id);
    return null;
  }

  for (const node of nodes) {
    const cycle = dfs(node.id, []);
    if (cycle) return cycle;
  }
  return null;
}

export function validateCourseDirectory(courseDir: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const slug = path.basename(courseDir);

  const requestPath = path.join(courseDir, "request.json");
  if (fs.existsSync(requestPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(requestPath, "utf8")) as unknown;
      const parsed = CourseRequestSchema.safeParse(raw);
      if (!parsed.success) {
        for (const err of parsed.error.issues) {
          issues.push({
            scope: `courses/${slug}/request.json`,
            message: `${err.path.join(".") || "(root)"}: ${err.message}`,
          });
        }
      } else {
        const totalWeight = Object.values(parsed.data.modeWeights).reduce(
          (acc, weight) => acc + weight,
          0,
        );
        if (totalWeight !== 100) {
          issues.push({
            scope: `courses/${slug}/request.json`,
            message: `modeWeights must sum to 100 (got ${totalWeight})`,
          });
        }
      }
    } catch (err) {
      issues.push({
        scope: `courses/${slug}/request.json`,
        message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  const manifestPath = path.join(courseDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    if (!fs.existsSync(requestPath)) {
      issues.push({
        scope: `courses/${slug}`,
        message: "Course directory contains neither manifest.json nor request.json",
      });
    }
    return issues;
  }

  let manifest: CourseManifest;
  try {
    const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as unknown;
    const parsed = CourseManifestSchema.safeParse(raw);
    if (!parsed.success) {
      for (const err of parsed.error.issues) {
        issues.push({
          scope: `courses/${slug}/manifest.json`,
          message: `${err.path.join(".") || "(root)"}: ${err.message}`,
        });
      }
      return issues;
    }
    manifest = parsed.data;
  } catch (err) {
    issues.push({
      scope: `courses/${slug}/manifest.json`,
      message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    });
    return issues;
  }

  if (manifest.request.slug !== slug) {
    issues.push({
      scope: `courses/${slug}/manifest.json`,
      message: `request.slug "${manifest.request.slug}" does not match folder name "${slug}"`,
    });
  }

  const nodeIds = new Set<string>();
  for (const node of manifest.nodes) {
    if (nodeIds.has(node.id)) {
      issues.push({
        scope: `courses/${slug}/manifest.json`,
        message: `Duplicate node id "${node.id}"`,
      });
    }
    nodeIds.add(node.id);
  }

  for (const node of manifest.nodes) {
    for (const prereq of node.prerequisites) {
      if (!nodeIds.has(prereq)) {
        issues.push({
          scope: `courses/${slug}/manifest.json`,
          message: `Node "${node.id}" references unknown prerequisite "${prereq}"`,
        });
      }
    }
  }

  const cycle = detectPrerequisiteCycle(manifest.nodes);
  if (cycle) {
    issues.push({
      scope: `courses/${slug}/manifest.json`,
      message: `Prerequisite DAG cycle detected: ${cycle.join(" -> ")}`,
    });
  }

  const citationIds = new Set(manifest.citations.map((c) => c.id));
  for (const node of manifest.nodes) {
    for (const block of node.blocks) {
      if (block.kind === "prose") {
        for (const cid of block.citationIds) {
          if (!citationIds.has(cid)) {
            issues.push({
              scope: `courses/${slug}/manifest.json`,
              message: `Node "${node.id}" references unknown citation id "${cid}"`,
            });
          }
        }
      }
    }
  }

  for (const question of manifest.calibrationQuestions) {
    if (!nodeIds.has(question.unlocksNodeId)) {
      issues.push({
        scope: `courses/${slug}/manifest.json`,
        message: `Calibration question "${question.id}" references unknown node "${question.unlocksNodeId}"`,
      });
    }
  }

  const budgetMinutes =
    manifest.request.timeBudget.days * manifest.request.timeBudget.minutesPerDay;
  const activeMinutes =
    manifest.nodes
      .filter((n) => !n.prunedByTimeBudget)
      .reduce((acc, n) => acc + n.estimatedMinutes, 0) +
    manifest.capstone.estimatedMinutes;

  if (activeMinutes > budgetMinutes) {
    issues.push({
      scope: `courses/${slug}/manifest.json`,
      message: `Active course minutes (${activeMinutes}m) exceed time budget (${budgetMinutes}m)`,
    });
  }

  return issues;
}

function walkFiles(dir: string, extensions: Set<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, extensions, out);
    } else if (extensions.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

export function lintTokenizedColors(repoRoot: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const targets = [
    path.join(repoRoot, "packages", "ui-primitives", "src"),
    path.join(repoRoot, "packages", "player-app", "src"),
    path.join(repoRoot, "courses"),
  ];

  const exts = new Set([".ts", ".tsx", ".css"]);
  for (const target of targets) {
    for (const file of walkFiles(target, exts)) {
      const rel = path.relative(repoRoot, file);
      // tokens.css is the sole home of raw color hex values.
      if (rel === path.join("packages", "player-app", "src", "styles", "tokens.css")) {
        continue;
      }
      if (file.endsWith(".test.ts") || file.endsWith(".test.tsx")) {
        continue;
      }
      const text = fs.readFileSync(file, "utf8");
      const twMatches = text.match(ARBITRARY_TAILWIND_HEX_RE);
      if (twMatches) {
        issues.push({
          scope: rel,
          message: `Forbidden arbitrary Tailwind hex class(es): ${twMatches.join(", ")}`,
        });
      }
      if (file.endsWith(".css")) {
        const cssHexMatches = text.match(/#[0-9a-fA-F]{3,8}\b/g);
        if (cssHexMatches) {
          issues.push({
            scope: rel,
            message: `Non-tokenized CSS hex color(s) found outside tokens.css: ${cssHexMatches.join(", ")}`,
          });
        }
      } else {
        const inlineHexMatches = text.match(RAW_HEX_IN_TSX_STYLE_RE);
        if (inlineHexMatches) {
          issues.push({
            scope: rel,
            message: `Raw inline hex color(s) found in source: ${inlineHexMatches.join(", ")}`,
          });
        }
      }
    }
  }
  return issues;
}

export function validateWorkspace(repoRoot: string): {
  coursesChecked: number;
  issues: ValidationIssue[];
} {
  const issues: ValidationIssue[] = [];
  const coursesRoot = path.join(repoRoot, "courses");
  let coursesChecked = 0;

  if (fs.existsSync(coursesRoot)) {
    const entries = fs
      .readdirSync(coursesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."));

    for (const entry of entries) {
      coursesChecked += 1;
      issues.push(...validateCourseDirectory(path.join(coursesRoot, entry.name)));
    }
  }

  issues.push(...lintTokenizedColors(repoRoot));
  return { coursesChecked, issues };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { coursesChecked, issues } = validateWorkspace(repoRoot);

  if (issues.length > 0) {
    console.error(`Validation failed with ${issues.length} issue(s):`);
    for (const issue of issues) {
      console.error(`  [${issue.scope}] ${issue.message}`);
    }
    process.exit(1);
  }

  console.log(
    `Atelier Learn validation passed (${coursesChecked} course(s) checked, tokenized color lint clean).`,
  );
}
