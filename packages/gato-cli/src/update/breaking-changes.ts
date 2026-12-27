import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { compareVersions, isVersion } from "./version.js";

const BREAKING_CHANGES_PATH = "gato/breaking-changes.json";
const UNRELEASED = "next";

function isRelease(value: string): boolean {
  return value === UNRELEASED || isVersion(value);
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
    const raw = await readFile(join(sourceDir, BREAKING_CHANGES_PATH));
    return breakingChangesSchema.parse(JSON.parse(raw.toString()));
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") {
      return [];
    }
    throw new Error(`Could not read ${BREAKING_CHANGES_PATH}: ${message}`);
  }
}

function entryLines(label: string, entry: BreakingChange): string[] {
  return [
    `  ${label} ${entry.module}: ${entry.change}`,
    `    To do: ${entry.action}`,
  ];
}

export function breakingChangeLines(input: {
  entries: readonly BreakingChange[];
  from: string;
  to: string;
  installed: readonly string[];
}): string[] {
  const { from, to, installed } = input;
  const released: BreakingChange[] = [];
  const unreleased: BreakingChange[] = [];
  for (const entry of input.entries) {
    if (!installed.includes(entry.module)) {
      continue;
    }
    if (entry.release === UNRELEASED) {
      unreleased.push(entry);
    } else if (
      compareVersions(entry.release, from) > 0 &&
      compareVersions(entry.release, to) <= 0
    ) {
      released.push(entry);
    }
  }
  released.sort((a, b) => compareVersions(a.release, b.release));
  const lines = [
    ...released.flatMap((entry) => entryLines(entry.release, entry)),
    ...unreleased.flatMap((entry) => entryLines("unreleased", entry)),
  ];
  return lines.length === 0
    ? []
    : [`Breaking changes since ${from}:`, ...lines];
}

export function releaseNotesLines(repo: string): string[] {
  return /^https?:\/\//.test(repo)
    ? [
        `Release notes: ${repo.replace(/\/$/, "").replace(/\.git$/, "")}/releases`,
      ]
    : [];
}
