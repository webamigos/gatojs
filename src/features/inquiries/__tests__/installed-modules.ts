import { existsSync } from "node:fs";
import path from "node:path";

// WHY: a project may have inquiries without the modules of jobs and webhooks.
export function isInstalled(key: string): boolean {
  return existsSync(path.join(process.cwd(), "src/features", key, "module.ts"));
}

export function disabledIfInstalled(
  ...keys: string[]
): Record<string, { enabled: false }> {
  return Object.fromEntries(
    keys.filter(isInstalled).map((key) => [key, { enabled: false }]),
  );
}
