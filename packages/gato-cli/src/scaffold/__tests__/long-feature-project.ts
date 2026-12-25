import {
  GET_NOTE_QUERY,
  LIST_NOTES_QUERY,
  makeDataProject,
  MODULE_WITH_PERMISSION,
  NOTE_BLOCK,
} from "./data-project.js";
import { FIXTURE_STATE } from "./fixture-project.js";

export const FEATURE_OF_17 = "abcdefghij-klmnop";
export const FEATURE_OF_37 = "abcdefghij-klmnopqrst-uvwxyzabcd-efgh";
export const FEATURE_OF_50 =
  "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnopqrstu";

export function makeLongFeatureProject(feature: string): Promise<string> {
  const state = {
    ...FIXTURE_STATE,
    projectModules: {
      [feature]: {
        manifest: {
          name: feature,
          version: "0.1.0",
          description: "Long",
          files: [
            `src/features/${feature}/**`,
            `prisma/schema/${feature}.prisma`,
          ],
        },
      },
    },
  };
  return makeDataProject({
    notesPrisma: null,
    files: {
      ".gato/state.json": `${JSON.stringify(state, null, 2)}\n`,
      [`prisma/schema/${feature}.prisma`]: NOTE_BLOCK,
      [`src/features/${feature}/module.ts`]: MODULE_WITH_PERMISSION.replaceAll(
        "notes",
        feature,
      ),
      [`src/features/${feature}/services/queries/list-notes-query.ts`]:
        LIST_NOTES_QUERY,
      [`src/features/${feature}/services/queries/get-note-query.ts`]:
        GET_NOTE_QUERY,
    },
  });
}

export const KEY_OF_57_TOOL_FILE = `import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listNotesQuery } from "./services/queries/list-notes-query";

export const mcpTools = defineMcpTools("abcdefghij-klmnop", {
  "abcdefghij-klmnop.abcdefghij-klmnopqrst-uvwxyzabcd-efghij": defineQueryTool({
    title: "Abcdefghij klmnopqrst uvwxyzabcd efghij",
    description:
      "Lists records of the organization from the abcdefghij-klmnop module.",
    input: z.object({ limit: z.number().int().min(1).max(100).default(50) }),
    output: z.object({
      items: z.array(z.object({ id: z.string() })),
      hasMore: z.boolean(),
    }),
    run: async ({ limit }) => {
      const rows = await listNotesQuery();
      return {
        items: rows.slice(0, limit).map(({ id }) => ({ id })),
        hasMore: rows.length > limit,
      };
    },
  }),
});
`;

export const KEY_OF_58_TOOL_FILE = `import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { getNoteQuery } from "./services/queries/get-note-query";

export const mcpTools = defineMcpTools("abcdefghij-klmnop", {
  "abcdefghij-klmnop.abcdefghij-klmnopqrst-uvwxyzabcd-efghijk": defineQueryTool(
    {
      title: "Abcdefghij klmnopqrst uvwxyzabcd efghijk",
      description:
        "Returns one record of the organization from the abcdefghij-klmnop module by its id.",
      input: z.object({ id: idSchema }),
      output: z.object({ item: z.object({ id: z.string() }).nullable() }),
      run: async ({ id }) => {
        const row = await getNoteQuery(id);
        if (row === null) {
          return { item: null };
        }
        return { item: { id: row.id } };
      },
    },
  ),
});
`;

export const KEY_OF_64_TOOL_FILE = `import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listNotesQuery } from "./services/queries/list-notes-query";

export const mcpTools = defineMcpTools("abcdefghij-klmnop", {
  "abcdefghij-klmnop.abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnopq":
    defineQueryTool({
      title: "Abcdefghij klmnopqrst uvwxyzabcd efghijklmnopq",
      description:
        "Lists records of the organization from the abcdefghij-klmnop module.",
      input: z.object({ limit: z.number().int().min(1).max(100).default(50) }),
      output: z.object({
        items: z.array(z.object({ id: z.string() })),
        hasMore: z.boolean(),
      }),
      run: async ({ limit }) => {
        const rows = await listNotesQuery();
        return {
          items: rows.slice(0, limit).map(({ id }) => ({ id })),
          hasMore: rows.length > limit,
        };
      },
    }),
});
`;

export const FEATURE_OF_37_TOOL_FILE = `import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listNotesQuery } from "./services/queries/list-notes-query";

export const mcpTools = defineMcpTools(
  "abcdefghij-klmnopqrst-uvwxyzabcd-efgh",
  {
    "abcdefghij-klmnopqrst-uvwxyzabcd-efgh.list": defineQueryTool({
      title: "List notes",
      description:
        "Lists records of the organization from the abcdefghij-klmnopqrst-uvwxyzabcd-efgh module.",
      input: z.object({ limit: z.number().int().min(1).max(100).default(50) }),
      output: z.object({
        items: z.array(z.object({ id: z.string() })),
        hasMore: z.boolean(),
      }),
      run: async ({ limit }) => {
        const rows = await listNotesQuery();
        return {
          items: rows.slice(0, limit).map(({ id }) => ({ id })),
          hasMore: rows.length > limit,
        };
      },
    }),
  },
);
`;
