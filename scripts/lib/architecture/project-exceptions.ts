import type { z } from "zod";

export interface Finding {
  key: string;
  message: string;
}

export function readProjectFile<T>(
  schema: z.ZodType<T>,
  source: string | null,
): T | null {
  try {
    return schema.parse(source === null ? {} : JSON.parse(source));
  } catch {
    return null;
  }
}

export function applyProjectExceptions(
  label: string,
  findings: readonly Finding[],
  exceptions: ReadonlyMap<string, string>,
): string[] {
  const found = new Set(findings.map(({ key }) => key));
  const refused = [...exceptions].flatMap(([key, reason]) => {
    const entry = `${label}[${JSON.stringify(key)}]`;
    if (reason.trim() === "") {
      return [`${entry} needs a reason`];
    }
    return found.has(key) ? [] : [`${entry} is stale. Remove the entry.`];
  });
  return [
    ...findings
      .filter(({ key }) => !exceptions.has(key))
      .map(({ message }) => message),
    ...refused,
  ];
}
