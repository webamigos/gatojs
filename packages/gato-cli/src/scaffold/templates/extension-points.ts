import { displayName } from "../names.js";

const NEW_ENTRY_STABILITY = "experimental";

type CatalogEntry = { stability: string; description: string };

type Catalog = Record<string, unknown>;

const SECTIONS = [
  "nav",
  "events",
  "commands",
  "permissions",
  "mcpTools",
] as const;

function withEntries(
  section: unknown,
  descriptions: Record<string, string>,
): Record<string, CatalogEntry> {
  const entries = { ...(section as Record<string, CatalogEntry>) };
  for (const [id, description] of Object.entries(descriptions)) {
    if (!Object.hasOwn(entries, id)) {
      entries[id] = { stability: NEW_ENTRY_STABILITY, description };
    }
  }
  return entries;
}

export function addCatalogEntries(
  previous: string | null,
  input: {
    feature: string;
    nav?: Record<string, string>;
    events?: Record<string, string>;
    commands?: Record<string, string>;
    permissions?: Record<string, string>;
    mcpTools?: Record<string, string>;
  },
): string {
  const catalog: Catalog =
    previous === null
      ? {
          stability: NEW_ENTRY_STABILITY,
          description: displayName(input.feature),
        }
      : JSON.parse(previous);
  for (const section of SECTIONS) {
    const descriptions = input[section];
    if (descriptions !== undefined) {
      catalog[section] = withEntries(catalog[section], descriptions);
    }
  }
  return `${JSON.stringify(catalog, null, 2)}\n`;
}
