import { z } from "zod";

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

export interface Finding {
  key: string;
  message: string;
}

function parseJson(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return undefined;
  }
}

export function readTenantGuardExceptions(
  source: string | null,
): TenantGuardExceptions {
  const parsed = projectFileSchema.safeParse(
    source === null ? {} : parseJson(source),
  );
  if (!parsed.success) {
    return { entrypoints: new Map(), rawSql: new Map(), problems: [MALFORMED] };
  }
  return {
    entrypoints: new Map(Object.entries(parsed.data.entrypoints)),
    rawSql: new Map(Object.entries(parsed.data.rawSql)),
    problems: [],
  };
}

export function applyExceptions(
  section: "entrypoints" | "rawSql",
  findings: readonly Finding[],
  exceptions: ReadonlyMap<string, string>,
): string[] {
  const found = new Set(findings.map(({ key }) => key));
  const refused = [...exceptions].flatMap(([key, reason]) => {
    const entry = `${PROJECT_FILE}: ${section}[${JSON.stringify(key)}]`;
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
