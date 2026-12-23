import { z } from "zod";
import {
  applyProjectExceptions,
  type Finding,
  readProjectFile,
} from "./project-exceptions";

const PROJECT_FILE = "tenant-guard.project.json";
const MALFORMED = `${PROJECT_FILE} must be JSON like { "entrypoints": { "<path>#<export>": "<reason>" }, "rawSql": { "<path>": "<reason>" } }`;

const reasonsSchema = z.record(z.string(), z.string()).default({});
const projectFileSchema = z.strictObject({
  entrypoints: reasonsSchema,
  rawSql: reasonsSchema,
});

interface TenantGuardExceptions {
  entrypoints: ReadonlyMap<string, string>;
  rawSql: ReadonlyMap<string, string>;
  problems: string[];
}

export function readTenantGuardExceptions(
  source: string | null,
): TenantGuardExceptions {
  const projectFile = readProjectFile(projectFileSchema, source);
  if (projectFile === null) {
    return { entrypoints: new Map(), rawSql: new Map(), problems: [MALFORMED] };
  }
  return {
    entrypoints: new Map(Object.entries(projectFile.entrypoints)),
    rawSql: new Map(Object.entries(projectFile.rawSql)),
    problems: [],
  };
}

export function applyExceptions(
  section: "entrypoints" | "rawSql",
  findings: readonly Finding[],
  exceptions: ReadonlyMap<string, string>,
): string[] {
  return applyProjectExceptions(
    `${PROJECT_FILE}: ${section}`,
    findings,
    exceptions,
  );
}
