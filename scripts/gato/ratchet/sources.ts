import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { parseFloor, tightenFloor, type Floor } from "./floor";
import { classifyReason } from "./pick";

const gateEntrySchema = z.object({
  file: z.string(),
  mutator: z.string(),
  reason: z.string(),
});

export type GateEntry = z.infer<typeof gateEntrySchema>;

export type RatchetGate = { critical: string[]; allowed: unknown[] };

export type MutationReport = {
  score: number;
  generatedAt: string;
  sourcesChangedAt: string;
};

export type RatchetInput = {
  root: string;
  gate: RatchetGate;
  strykerBreak: number;
  legacyAllowlist: string[];
  report?: MutationReport;
  mutateFiles?: MutateFile[];
  today?: string;
  entryDate?: (entry: GateEntry) => string | undefined;
};

export type MutateFile = { path: string; mutants: number };

export type Candidate = {
  source: string;
  id: string;
  label: string;
  cost: number;
  ageDays: number;
  killable: boolean;
  securitySensitive: boolean;
};

export interface RatchetSource {
  id: string;
  candidates(state: RatchetInput): Candidate[];
  apply(candidate: Candidate, root: string): void;
}

const GATE_FILE = "mutation-gate.json";
const FLOOR_FILE = "ratchet-floor.json";
const STRYKER_FILE = "stryker.config.json";
const LEGACY_NAMES_FILE = "scripts/gato/legacy-names.ts";
const BREAK_HEADROOM = 3;
const SECURITY_PATH = /(^|\/)(auth|tenant-scope|crypto|encryption)(\/|$)/;

function readText(root: string, name: string): string {
  return readFileSync(path.join(root, name)).toString();
}

function readJson<T>(root: string, name: string): T {
  return JSON.parse(readText(root, name)) as T;
}

function writeJson(root: string, name: string, value: unknown): void {
  writeFileSync(path.join(root, name), `${JSON.stringify(value, null, 2)}\n`);
}

function readFloor(root: string): Floor {
  return parseFloor(readText(root, FLOOR_FILE), FLOOR_FILE);
}

function countAllowedPerFile(entries: GateEntry[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) {
    counts[entry.file] = (counts[entry.file] ?? 0) + 1;
  }
  return counts;
}

const MS_PER_DAY = 86_400_000;

function ageInDays(date: string | undefined, today: string | undefined) {
  if (!date || !today) {
    return 0;
  }
  return Math.max(
    0,
    Math.round((Date.parse(today) - Date.parse(date)) / MS_PER_DAY),
  );
}

function idPayload(candidate: Candidate): string {
  return candidate.id.slice(candidate.id.indexOf(":") + 1);
}

export const allowedEntrySource: RatchetSource = {
  id: "allowed",
  candidates(state) {
    const entries = state.gate.allowed.map((entry) =>
      gateEntrySchema.parse(entry),
    );
    const perFile = countAllowedPerFile(entries);
    return entries.map((entry) => ({
      source: "allowed",
      id: `allowed:${entry.file}:${entry.mutator}`,
      label: `allowed ${entry.file} ${entry.mutator}`,
      cost: perFile[entry.file] ?? 1,
      ageDays: ageInDays(state.entryDate?.(entry), state.today),
      killable: classifyReason(entry.reason) === "killable",
      securitySensitive: SECURITY_PATH.test(entry.file),
    }));
  },
  apply(candidate, root) {
    const payload = idPayload(candidate);
    const gate = readJson<RatchetGate>(root, GATE_FILE);
    const index = gate.allowed.findIndex((raw) => {
      const entry = gateEntrySchema.parse(raw);
      return `${entry.file}:${entry.mutator}` === payload;
    });
    if (index < 0) {
      throw new Error(`no allowed entry for ${candidate.id}`);
    }
    gate.allowed.splice(index, 1);
    writeJson(root, GATE_FILE, gate);
    const floor = readFloor(root);
    writeJson(
      root,
      FLOOR_FILE,
      tightenFloor(floor, {
        ...floor,
        allowedPerFile: countAllowedPerFile(
          gate.allowed.map((entry) => gateEntrySchema.parse(entry)),
        ),
      }),
    );
  },
};

export const criticalPrefixSource: RatchetSource = {
  id: "critical",
  candidates(state) {
    const uncovered = (state.mutateFiles ?? []).filter(
      (file) =>
        !state.gate.critical.some((prefix) => file.path.startsWith(prefix)),
    );
    return uncovered.map((file) => ({
      source: "critical",
      id: `critical:${file.path}`,
      label: `critical ${file.path}`,
      cost: file.mutants,
      ageDays: 0,
      killable: true,
      securitySensitive: SECURITY_PATH.test(file.path),
    }));
  },
  apply(candidate, root) {
    const prefix = idPayload(candidate);
    const gate = readJson<RatchetGate>(root, GATE_FILE);
    if (!gate.critical.includes(prefix)) {
      gate.critical.push(prefix);
    }
    writeJson(root, GATE_FILE, gate);
    const floor = readFloor(root);
    writeJson(
      root,
      FLOOR_FILE,
      tightenFloor(floor, { ...floor, critical: gate.critical }),
    );
  },
};

export const strykerBreakSource: RatchetSource = {
  id: "break",
  candidates(state) {
    const report = state.report;
    if (!report) {
      return [];
    }
    if (Date.parse(report.generatedAt) < Date.parse(report.sourcesChangedAt)) {
      throw new Error(
        "stale mutation report: rerun npm run test:mutation first",
      );
    }
    if (report.score < state.strykerBreak + BREAK_HEADROOM) {
      return [];
    }
    const target = state.strykerBreak + 1;
    return [
      {
        source: "break",
        id: `break:${target}`,
        label: `break ${state.strykerBreak} -> ${target}`,
        cost: 1,
        ageDays: 0,
        killable: true,
        securitySensitive: false,
      },
    ];
  },
  apply(candidate, root) {
    const target = Number(idPayload(candidate));
    const config = readJson<{ thresholds: { break: number } }>(
      root,
      STRYKER_FILE,
    );
    if (target <= config.thresholds.break) {
      throw new Error(
        `break ${target} would loosen the current ${config.thresholds.break}`,
      );
    }
    config.thresholds.break = target;
    writeJson(root, STRYKER_FILE, config);
    const floor = readFloor(root);
    writeJson(
      root,
      FLOOR_FILE,
      tightenFloor(floor, { ...floor, strykerBreak: target }),
    );
  },
};

function removeAllowlistObject(source: string, entryPath: string): string {
  const marker = source.indexOf(`path: "${entryPath}"`);
  if (marker < 0) {
    throw new Error(`no legacy allowlist object for ${entryPath}`);
  }
  const objectStart = source.lastIndexOf("{", marker);
  const objectEnd = source.indexOf("}", marker);
  const lineStart = source.lastIndexOf("\n", objectStart) + 1;
  let end = objectEnd + 1;
  if (source[end] === ",") {
    end += 1;
  }
  if (source[end] === "\n") {
    end += 1;
  }
  return source.slice(0, lineStart) + source.slice(end);
}

export const legacyAllowlistSource: RatchetSource = {
  id: "legacy",
  candidates(state) {
    return state.legacyAllowlist.map((entryPath) => ({
      source: "legacy",
      id: `legacy:${entryPath}`,
      label: `legacy allowlist ${entryPath}`,
      cost: 1,
      ageDays: 0,
      killable: true,
      securitySensitive: false,
    }));
  },
  apply(candidate, root) {
    const entryPath = idPayload(candidate);
    writeFileSync(
      path.join(root, LEGACY_NAMES_FILE),
      removeAllowlistObject(readText(root, LEGACY_NAMES_FILE), entryPath),
    );
    const floor = readFloor(root);
    writeJson(
      root,
      FLOOR_FILE,
      tightenFloor(floor, {
        ...floor,
        legacyAllowlist: floor.legacyAllowlist.filter(
          (item) => item !== entryPath,
        ),
      }),
    );
  },
};

export const ratchetSources: RatchetSource[] = [
  allowedEntrySource,
  criticalPrefixSource,
  strykerBreakSource,
  legacyAllowlistSource,
];

export type SourceId = "allowed" | "critical" | "break" | "legacy";

export const sourcesById: Record<SourceId, RatchetSource> = {
  allowed: allowedEntrySource,
  critical: criticalPrefixSource,
  break: strykerBreakSource,
  legacy: legacyAllowlistSource,
};
