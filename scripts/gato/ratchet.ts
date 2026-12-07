import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ALLOWLIST } from "./legacy-names";
import { parseSkipFile, SkipFileError, type SkipFile } from "./ratchet/brakes";
import { FloorError } from "./ratchet/floor";
import { excludeSkipped, rankCandidates } from "./ratchet/pick";
import {
  ratchetSources,
  type Candidate,
  type MutationReport,
  type RatchetInput,
} from "./ratchet/sources";

const SKIP_FILE = ".gato/ratchet-skip.json";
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

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function readJson(root: string, name: string): unknown {
  return JSON.parse(readFileSync(path.join(root, name)).toString());
}

function readSkipFile(root: string): SkipFile {
  const file = path.join(root, SKIP_FILE);
  if (!existsSync(file)) {
    return { failures: {}, skipped: [] };
  }
  return parseSkipFile(readFileSync(file).toString(), SKIP_FILE);
}

function scoreOf(report: z.infer<typeof reportSchema>): number {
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
): MutationReport | undefined {
  const file = path.join(root, REPORT_FILE);
  if (!existsSync(file)) {
    return undefined;
  }
  const changedAt = execFileSync(
    "git",
    ["-C", root, "log", "-1", "--format=%cI", "--", ...mutate],
    { encoding: "utf8" },
  ).trim();
  return {
    score: scoreOf(reportSchema.parse(readJson(root, REPORT_FILE))),
    generatedAt: statSync(file).mtime.toISOString(),
    sourcesChangedAt: changedAt || new Date(0).toISOString(),
  };
}

function readInput(root: string): RatchetInput {
  const stryker = strykerSchema.parse(readJson(root, "stryker.config.json"));
  return {
    root,
    gate: gateSchema.parse(readJson(root, "mutation-gate.json")),
    strykerBreak: stryker.thresholds.break,
    legacyAllowlist: ALLOWLIST.map((entry) => entry.path),
    report: readReport(root, stryker.mutate ?? []),
  };
}

function rankedCandidates(input: RatchetInput, skip: SkipFile): Candidate[] {
  const all = ratchetSources.flatMap((source) => source.candidates(input));
  return rankCandidates(excludeSkipped(all, skip));
}

function nextSteps(candidate: Candidate): string[] {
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

function main(argv: string[]): void {
  const root = process.cwd();
  const skip = readSkipFile(root);
  const input = readInput(root);
  const ranked = rankedCandidates(input, skip);
  const itemIndex = argv.indexOf("--item");
  if (itemIndex >= 0) {
    const id = argv[itemIndex + 1];
    const chosen = ranked.find((candidate) => candidate.id === id);
    if (!chosen) {
      throw new Error(`no ratchet candidate ${id}`);
    }
    const source = ratchetSources.find((item) => item.id === chosen.source);
    if (argv.includes("--dry-print")) {
      print(`would apply ${chosen.id}`);
    } else {
      source?.apply(chosen, root);
      print(`applied ${chosen.id}`);
    }
    for (const step of nextSteps(chosen)) {
      print(`next: ${step}`);
    }
    return;
  }
  for (const candidate of ranked) {
    print(`${candidate.id}\t${candidate.label}`);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (error instanceof SkipFileError || error instanceof FloorError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  throw error;
}
