import fs from "node:fs";
import path from "node:path";
import type { ValidationIssue } from "./validate-courses";

interface RawFlag {
  description?: string;
  kind?: string;
  variants?: string[];
  defaults?: Record<string, string>;
  labs?: boolean;
  removeBy?: string;
}

const CHANNELS = ["dev", "beta", "stable"];
const VERSION_RE = /^\d+\.\d+\.\d+$/;

function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function validateFlags(
  registry: Record<string, RawFlag>,
  appVersion: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const [key, flag] of Object.entries(registry)) {
    const report = (message: string) => issues.push({ scope: `flag ${key}`, message });
    const variants = flag.variants ?? [];

    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)) report("key must be kebab-case");
    if (!flag.description?.trim()) report("needs a description");
    if (variants.length < 2) report("needs at least two variants");
    for (const channel of CHANNELS) {
      const value = flag.defaults?.[channel];
      if (value === undefined || !variants.includes(value)) {
        report(`${channel} default must be one of its variants`);
      }
    }
    if (flag.labs && !(variants.includes("off") && variants.includes("on"))) {
      report("Labs flags need \"off\" and \"on\" variants");
    }

    if (flag.kind === "debug") continue;
    if (flag.kind !== "release" && flag.kind !== "experiment") {
      report("kind must be release, experiment, or debug");
    } else if (!flag.removeBy || !VERSION_RE.test(flag.removeBy)) {
      report("needs a removeBy version such as 0.4.0");
    } else if (compareVersions(appVersion, flag.removeBy) >= 0) {
      report(`was due for removal in ${flag.removeBy}. Delete the flag, or move removeBy on purpose.`);
    }
  }
  return issues;
}

export function validateFlagRegistry(repoRoot: string): ValidationIssue[] {
  const read = (file: string): unknown =>
    JSON.parse(fs.readFileSync(path.join(repoRoot, file), "utf8"));
  const registry = read("packages/player-app/src/flags/flags.json") as Record<string, RawFlag>;
  const { version } = read("src-tauri/tauri.conf.json") as { version: string };
  return validateFlags(registry, version);
}
