import type { SkippedEntry } from "../types.js";

type Messages = { [key: string]: string | Messages };

function mergeMessages(
  existing: Messages,
  added: Messages,
  prefix: string,
  report: (key: string, kept: string | Messages) => void,
): Messages {
  const merged: Messages = { ...existing };
  for (const [key, text] of Object.entries(added)) {
    const current = merged[key];
    if (!Object.hasOwn(merged, key)) {
      merged[key] = text;
    } else if (typeof current === "object" && typeof text === "object") {
      merged[key] = mergeMessages(current, text, `${prefix}${key}.`, report);
    } else if (current !== text) {
      report(`${prefix}${key}`, current);
    }
  }
  return merged;
}

export function addMessages(
  previous: string | null,
  path: string,
  messages: Record<string, string | Record<string, string>>,
): { next: string; skipped: SkippedEntry[] } {
  const existing: Messages = JSON.parse(previous ?? "{}");
  const skipped: SkippedEntry[] = [];
  const merged = mergeMessages(existing, messages, "", (key, kept) => {
    skipped.push({
      path,
      reason: `key ${key} has different text: kept ${JSON.stringify(kept)}`,
    });
  });
  return { next: `${JSON.stringify(merged, null, 2)}\n`, skipped };
}
