import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ALLOWLIST } from "../legacy-names";
import { canStart, parseSkipFile, type SkipFile } from "./brakes";
import { excludeSkipped, rankCandidates } from "./pick";
import {
  ratchetSources,
  sourcesById,
  type SourceId,
  type Candidate,
  type GateEntry,
  type MutationReport,
  type RatchetInput,
} from "./sources";

const SKIP_FILE = ".gato/ratchet-skip.json";
const EMPTY_SKIP_DOCUMENT = '{"failures":{},"skipped":[]}';
const REPORT_FILE = "reports/mutation/mutation.json";
const KILLED_STATUSES = ["Killed", "Timeout"];
const UNSCORED_STATUSES = ["Ignored", "CompileError", "RuntimeError"];

const gateSchema = z.object({
  critical: z.array(z.string()),
  allowed: z.array(
    z.object({
      file: z.string(),
      mutator: z.string(),
      original: z.string().optional(),
      replacement: z.string().optional(),
      reason: z.string(),
    }),
  ),
});

const strykerSchema = z.object({
  mutate: z.array(z.string()).optional(),
  thresholds: z.object({ break: z.number() }),
});

const reportSchema = z.object({
  files: z.record(
    z.string(),
    z.object({ mutants: z.array(z.object({ status: z.string() })) }),
  ),
});

function readJson(root: string, name: string): unknown {
  return JSON.parse(readFileSync(path.join(root, name)).toString());
}

function readSkipFile(root: string): SkipFile {
  const file = path.join(root, SKIP_FILE);
  const text = existsSync(file)
    ? readFileSync(file).toString()
    : EMPTY_SKIP_DOCUMENT;
  return parseSkipFile(text, SKIP_FILE);
}

export function scoreOf(report: z.infer<typeof reportSchema>): number {
  const statuses = Object.values(report.files).flatMap((file) =>
    file.mutants.map((mutant) => mutant.status),
  );
  const scored = statuses.filter(
    (status) => !UNSCORED_STATUSES.includes(status),
  );
  const killed = scored.filter((status) => KILLED_STATUSES.includes(status));
  return scored.length === 0 ? 0 : (killed.length / scored.length) * 100;
}

function readReport(
  root: string,
  mutate: string[],
  report: z.infer<typeof reportSchema>,
  deps: RatchetDeps,
): MutationReport {
  const changedAt = deps.sourcesChangedAt(mutate);
  return {
    score: scoreOf(report),
    generatedAt: statSync(path.join(root, REPORT_FILE)).mtime.toISOString(),
    sourcesChangedAt: changedAt || new Date(0).toISOString(),
  };
}

function readInput(root: string, deps: RatchetDeps): RatchetInput {
  const stryker = strykerSchema.parse(readJson(root, "stryker.config.json"));
  const input: RatchetInput = {
    root,
    gate: gateSchema.parse(readJson(root, "mutation-gate.json")),
    strykerBreak: stryker.thresholds.break,
    legacyAllowlist: ALLOWLIST.map((entry) => entry.path),
    today: deps.today,
    entryDate: deps.entryDate,
  };
  if (existsSync(path.join(root, REPORT_FILE))) {
    const report = reportSchema.parse(readJson(root, REPORT_FILE));
    input.report = readReport(root, stryker.mutate ?? [], report, deps);
    input.mutateFiles = Object.entries(report.files).map(([file, data]) => ({
      path: file,
      mutants: data.mutants.length,
    }));
  }
  return input;
}

function rankedCandidates(input: RatchetInput, skip: SkipFile): Candidate[] {
  const all = ratchetSources.flatMap((source) => source.candidates(input));
  return rankCandidates(excludeSkipped(all, skip));
}

export function nextSteps(candidate: Candidate): string[] {
  const steps = ["npm run test:mutation:gate", "npm run verify"];
  if (candidate.source === "allowed") {
    const file = candidate.id.split(":")[1];
    steps.unshift(`npm run test:mutation:task -- ${file} --all-lines`);
  }
  if (candidate.source === "legacy") {
    steps.unshift(
      "npm run test -- scripts/gato/__tests__/no-legacy-names.test.ts",
    );
  }
  return steps;
}

export type RatchetDeps = {
  root: string;
  today: string;
  openRatchetPrs: () => number;
  lastPrDate: () => string | undefined;
  sourcesChangedAt: (mutate: string[]) => string | undefined;
  write: (line: string) => void;
  entryDate?: (entry: GateEntry) => string | undefined;
};

function runItem(
  id: string | undefined,
  dryPrint: boolean,
  ranked: Candidate[],
  deps: RatchetDeps,
): number {
  const decision = canStart({
    openRatchetPrs: deps.openRatchetPrs(),
    lastPrDate: deps.lastPrDate(),
    today: deps.today,
  });
  if (!decision.ok) {
    deps.write(decision.reason);
    return 1;
  }
  const chosen = ranked.find((candidate) => candidate.id === id);
  if (!chosen) {
    deps.write(`no ratchet candidate ${id}`);
    return 1;
  }
  if (dryPrint) {
    deps.write(`would apply ${chosen.id}`);
  } else {
    sourcesById[chosen.source as SourceId].apply(chosen, deps.root);
    deps.write(`applied ${chosen.id}`);
  }
  for (const step of nextSteps(chosen)) {
    deps.write(`next: ${step}`);
  }
  return 0;
}

export function runRatchet(argv: string[], deps: RatchetDeps): number {
  try {
    const skip = readSkipFile(deps.root);
    const ranked = rankedCandidates(readInput(deps.root, deps), skip);
    const itemIndex = argv.indexOf("--item");
    if (itemIndex >= 0) {
      return runItem(
        argv[itemIndex + 1],
        argv.includes("--dry-print"),
        ranked,
        deps,
      );
    }
    for (const candidate of ranked) {
      deps.write(`${candidate.id}\t${candidate.label}`);
    }
    return 0;
  } catch (error) {
    deps.write((error as Error).message);
    return 1;
  }
}
