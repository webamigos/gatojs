import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { compareVersions, parseVersion } from "./version.js";

const BREAKING_CHANGES_PATH = "gato/breaking-changes.json";
const UNRELEASED = "next";

function isRelease(value: string): boolean {
  if (value === UNRELEASED) {
    return true;
  }
  try {
    parseVersion(value);
    return true;
  } catch {
    return false;
  }
}

const breakingChangesSchema = z.array(
  z.object({
    release: z
      .string()
      .refine(isRelease, `use a version like 0.2.0 or "${UNRELEASED}"`),
    module: z.string().min(1),
    change: z.string().min(1),
    action: z.string().min(1),
  }),
);

export type BreakingChange = z.infer<typeof breakingChangesSchema>[number];

export async function readBreakingChanges(
  sourceDir: string,
): Promise<BreakingChange[]> {
  try {
    const raw = await readFile(join(sourceDir, BREAKING_CHANGES_PATH), "utf8");
    return breakingChangesSchema.parse(JSON.parse(raw));
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") {
      return [];
    }
    throw new Error(`Could not read ${BREAKING_CHANGES_PATH}: ${message}`, {
      cause: error,
    });
  }
}

function compareReleases(a: BreakingChange, b: BreakingChange): number {
  if (a.release === UNRELEASED || b.release === UNRELEASED) {
    return Number(a.release === UNRELEASED) - Number(b.release === UNRELEASED);
  }
  return compareVersions(a.release, b.release);
}

export function breakingChangeLines(input: {
  entries: readonly BreakingChange[];
  from: string;
  to: string;
  installed: readonly string[];
}): string[] {
  const { from, to, installed } = input;
  const lines = input.entries
    .filter(({ module }) => installed.includes(module))
    .filter(
      ({ release }) =>
        release === UNRELEASED ||
        (compareVersions(release, from) > 0 &&
          compareVersions(release, to) <= 0),
    )
    .sort(compareReleases)
    .flatMap(({ release, module, change, action }) => [
      `  ${release === UNRELEASED ? "unreleased" : release} ${module}: ${change}`,
      `    To do: ${action}`,
    ]);
  return lines.length === 0
    ? []
    : [`Breaking changes since ${from}:`, ...lines];
}

export function releaseNotesLines(repo: string): string[] {
  return /^https?:\/\//.test(repo)
    ? [`Release notes: ${repo.replace(/\.git$/, "")}/releases`]
    : [];
}
