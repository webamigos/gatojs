import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ALLOWLIST } from "../legacy-names";

export type Floor = {
  strykerBreak: number;
  critical: string[];
  allowedPerFile: Record<string, number>;
  legacyAllowlist: string[];
};

export type CurrentState = Floor;

export class FloorError extends Error {
  name = "FloorError";
}

const floorSchema = z.object({
  strykerBreak: z.number(),
  critical: z.array(z.string()),
  allowedPerFile: z.record(z.string(), z.number()),
  legacyAllowlist: z.array(z.string()),
});

const gateSchema = z.object({
  critical: z.array(z.string()),
  allowed: z.array(z.object({ file: z.string() })),
});

export function parseFloor(text: string, filePath: string): Floor {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new FloorError(`Invalid ${filePath}: ${(error as Error).message}`);
  }
  const result = floorSchema.safeParse(json);
  if (!result.success) {
    throw new FloorError(`Invalid ${filePath}: ${result.error.message}`);
  }
  return result.data;
}

function readJson(root: string, name: string): unknown {
  return JSON.parse(readFileSync(path.join(root, name)).toString());
}

function readStrykerBreak(root: string): number {
  const config = readJson(root, "stryker.config.json") as {
    thresholds?: { break?: unknown };
  };
  const value = config.thresholds?.break;
  if (typeof value !== "number") {
    throw new FloorError("stryker break must be a number");
  }
  return value;
}

export function readCurrentState(root: string): CurrentState {
  const strykerBreak = readStrykerBreak(root);
  const gate = gateSchema.parse(readJson(root, "mutation-gate.json"));
  const allowedPerFile: Record<string, number> = {};
  for (const entry of gate.allowed) {
    allowedPerFile[entry.file] = (allowedPerFile[entry.file] ?? 0) + 1;
  }
  return {
    strykerBreak,
    critical: gate.critical,
    allowedPerFile,
    legacyAllowlist: ALLOWLIST.map((entry) => entry.path),
  };
}

export function compareToFloor(current: CurrentState, floor: Floor): string[] {
  const violations: string[] = [];
  if (current.strykerBreak < floor.strykerBreak) {
    violations.push(
      `stryker break ${current.strykerBreak} is below the floor ${floor.strykerBreak}`,
    );
  }
  for (const prefix of floor.critical) {
    if (!current.critical.some((covering) => prefix.startsWith(covering))) {
      violations.push(`critical prefix ${prefix} is no longer covered`);
    }
  }
  for (const [file, count] of Object.entries(current.allowedPerFile)) {
    const allowed = floor.allowedPerFile[file] ?? 0;
    if (count > allowed) {
      violations.push(
        `${file} has ${count} allowed entries, the floor allows ${allowed}`,
      );
    }
  }
  for (const entry of current.legacyAllowlist) {
    if (!floor.legacyAllowlist.includes(entry)) {
      violations.push(`legacy allowlist path ${entry} is not in the floor`);
    }
  }
  return violations;
}

export function tightenFloor(floor: Floor, current: CurrentState): Floor {
  const allowedPerFile: Record<string, number> = {};
  for (const [file, allowed] of Object.entries(floor.allowedPerFile)) {
    const count = Math.min(allowed, current.allowedPerFile[file] ?? 0);
    if (count > 0) {
      allowedPerFile[file] = count;
    }
  }
  return {
    strykerBreak: Math.max(floor.strykerBreak, current.strykerBreak),
    critical: [
      ...floor.critical,
      ...current.critical.filter((prefix) => !floor.critical.includes(prefix)),
    ],
    allowedPerFile,
    legacyAllowlist: floor.legacyAllowlist.filter((entry) =>
      current.legacyAllowlist.includes(entry),
    ),
  };
}
