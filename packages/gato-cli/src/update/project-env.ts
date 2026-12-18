import { readFile } from "node:fs/promises";
import { join } from "node:path";

const ASSIGNMENT = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;

function unquote(raw: string): string {
  const value = raw.trim();
  const quote = value[0];
  if (
    value.length >= 2 &&
    (quote === '"' || quote === "'") &&
    value.endsWith(quote)
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export function parseProjectEnv(text: string): Record<string, string> {
  const entries = text.split(/\r?\n/).flatMap((line) => {
    const match = ASSIGNMENT.exec(line);
    return match ? [[match[1] as string, unquote(match[2] as string)]] : [];
  });
  return Object.fromEntries(entries);
}

export async function readProjectEnv(
  projectDir: string,
): Promise<Record<string, string>> {
  try {
    return parseProjectEnv(await readFile(join(projectDir, ".env"), "utf8"));
  } catch {
    return {};
  }
}
