import { z } from "zod";

export type SkipFile = {
  failures: Record<string, number>;
  skipped: string[];
};

export class SkipFileError extends Error {
  name = "SkipFileError";
}

const FAILURE_LIMIT = 2;

const skipFileSchema = z.object({
  failures: z.record(z.string(), z.number()),
  skipped: z.array(z.string()),
});

export function parseSkipFile(text: string, filePath: string): SkipFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new SkipFileError(`Invalid ${filePath}: ${(error as Error).message}`);
  }
  const result = skipFileSchema.safeParse(json);
  if (!result.success) {
    throw new SkipFileError(`Invalid ${filePath}: ${result.error.message}`);
  }
  return result.data;
}

export type StartInput = {
  openRatchetPrs: number;
  lastPrDate: string | undefined;
  today: string;
};

export type StartDecision = { ok: true } | { ok: false; reason: string };

export function canStart(input: StartInput): StartDecision {
  if (input.openRatchetPrs > 0) {
    return { ok: false, reason: "a ratchet pull request is already open" };
  }
  if (input.lastPrDate === input.today) {
    return { ok: false, reason: "a ratchet pull request was opened today" };
  }
  return { ok: true };
}

export function registerFailure(skip: SkipFile, itemId: string): SkipFile {
  const count = (skip.failures[itemId] ?? 0) + 1;
  const alreadySkipped = skip.skipped.includes(itemId);
  return {
    failures: { ...skip.failures, [itemId]: count },
    skipped:
      count >= FAILURE_LIMIT && !alreadySkipped
        ? [...skip.skipped, itemId]
        : skip.skipped,
  };
}
