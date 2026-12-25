export const LIST_QUERY = `import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import type { NoteRow } from "../../contracts/notes.types";

export async function listQuery(
  limit: number,
  offset: number,
): Promise<NoteRow[]> {
  const { organizationId } = await requireModuleAccess("notes");
  return prisma.note.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    skip: offset,
    select: { id: true, createdAt: true, updatedAt: true },
  });
}
`;

export const GET_QUERY = `import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { idSchema } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { NoteRow } from "../../contracts/notes.types";

export async function getQuery(id: string): Promise<NoteRow | null> {
  const { organizationId } = await requireModuleAccess("notes");
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    return null;
  }
  return prisma.note.findFirst({
    where: { id: parsed.data, organizationId },
    select: { id: true, createdAt: true, updatedAt: true },
  });
}
`;

export const LONG_LIST_QUERY = `import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import type { NoteRow } from "../../contracts/notes.types";

export async function listAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnopQuery(
  limit: number,
  offset: number,
): Promise<NoteRow[]> {
  const { organizationId } = await requireModuleAccess("notes");
  return prisma.note.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    skip: offset,
    select: { id: true, createdAt: true, updatedAt: true },
  });
}
`;

export const LIST_TOOL_ENTRY = `  "notes.list": defineQueryTool({
    title: "List notes",
    description: "Lists the note records of the organization, newest first.",
    input: z.object({
      limit: z.number().int().min(1).max(100).default(50),
      offset: z.number().int().min(0).max(10_000).default(0),
    }),
    output: z.object({
      items: z.array(
        z.object({
          id: z.string(),
          createdAt: z.iso.datetime(),
          updatedAt: z.iso.datetime(),
        }),
      ),
      hasMore: z.boolean(),
    }),
    run: async ({ limit, offset }) => {
      const rows = await listQuery(limit + 1, offset);
      return {
        items: rows.slice(0, limit).map(({ id, createdAt, updatedAt }) => ({
          id,
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
        })),
        hasMore: rows.length > limit,
      };
    },
  }),
`;

export const GET_TOOL_ENTRY = `  "notes.get": defineQueryTool({
    title: "Get note",
    description: "Returns one note record of the organization by its id.",
    input: z.object({ id: idSchema }),
    output: z.object({
      item: z
        .object({
          id: z.string(),
          createdAt: z.iso.datetime(),
          updatedAt: z.iso.datetime(),
        })
        .nullable(),
    }),
    run: async ({ id }) => {
      const row = await getQuery(id);
      if (row === null) {
        return { item: null };
      }
      return {
        item: {
          id: row.id,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
      };
    },
  }),
`;

export const LIST_TOOL_FILE = `import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listQuery } from "./services/queries/list-query";

export const mcpTools = defineMcpTools("notes", {
${LIST_TOOL_ENTRY}});
`;

export const GET_TOOL_FILE = `import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { getQuery } from "./services/queries/get-query";

export const mcpTools = defineMcpTools("notes", {
${GET_TOOL_ENTRY}});
`;

export const LIST_AND_GET_TOOL_FILE = `import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listQuery } from "./services/queries/list-query";
import { idSchema } from "@/shared/lib/ids";
import { getQuery } from "./services/queries/get-query";

export const mcpTools = defineMcpTools("notes", {
${LIST_TOOL_ENTRY}${GET_TOOL_ENTRY}});
`;

export const REUSED_LIST_TOOL_FILE = `import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listNotesQuery } from "./services/queries/list-notes-query";

export const mcpTools = defineMcpTools("notes", {
  "notes.list": defineQueryTool({
    title: "List notes",
    description: "Lists records of the organization from the notes module.",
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

export const RECENT_NOTES_QUERY = `import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import type { NoteRow } from "../../contracts/notes.types";

export async function recentNotesQuery(limit: number): Promise<NoteRow[]> {
  const { organizationId } = await requireModuleAccess("notes");
  return prisma.note.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: { id: true, createdAt: true, updatedAt: true },
  });
}
`;

export const REUSED_LIMIT_TOOL_FILE = `import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { recentNotesQuery } from "./services/queries/recent-notes-query";

export const mcpTools = defineMcpTools("notes", {
  "notes.recent": defineQueryTool({
    title: "Recent notes",
    description: "Lists records of the organization from the notes module.",
    input: z.object({ limit: z.number().int().min(1).max(100).default(50) }),
    output: z.object({
      items: z.array(z.object({ id: z.string() })),
      hasMore: z.boolean(),
    }),
    run: async ({ limit }) => {
      const rows = await recentNotesQuery(limit + 1);
      return {
        items: rows.slice(0, limit).map(({ id }) => ({ id })),
        hasMore: rows.length > limit,
      };
    },
  }),
});
`;

export const REUSED_GET_TOOL_FILE = `import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { getNoteQuery } from "./services/queries/get-note-query";

export const mcpTools = defineMcpTools("notes", {
  "notes.find": defineQueryTool({
    title: "Get note",
    description:
      "Returns one record of the organization from the notes module by its id.",
    input: z.object({ id: idSchema }),
    output: z.object({ item: z.object({ id: z.string() }).nullable() }),
    run: async ({ id }) => {
      const row = await getNoteQuery(id);
      if (row === null) {
        return { item: null };
      }
      return { item: { id: row.id } };
    },
  }),
});
`;

export const TWO_TOOLS_OF_ONE_QUERY_FILE = `import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listQuery } from "./services/queries/list-query";

export const mcpTools = defineMcpTools("notes", {
${LIST_TOOL_ENTRY}  "notes.recent-notes": defineQueryTool({
    title: "Recent notes",
    description: "Lists records of the organization from the notes module.",
    input: z.object({
      limit: z.number().int().min(1).max(100).default(50),
      offset: z.number().int().min(0).max(10_000).default(0),
    }),
    output: z.object({
      items: z.array(z.object({ id: z.string() })),
      hasMore: z.boolean(),
    }),
    run: async ({ limit, offset }) => {
      const rows = await listQuery(limit + 1, offset);
      return {
        items: rows.slice(0, limit).map(({ id }) => ({ id })),
        hasMore: rows.length > limit,
      };
    },
  }),
});
`;

const HAND_WRITTEN_IMPORTS = `import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { z } from "zod";
import { countNotes } from "./services/queries/count-notes";
import type { NoteTotal } from "./contracts/notes.types";
`;

const HAND_WRITTEN_BODY = `
// WHY: the archive holds old rows that nobody reads.
const MAX_AGE_IN_DAYS = 30;

const total = z.object({
  open: z.number(),    closed: z.number(),
});

export const mcpTools = defineMcpTools("notes", {
  "notes.count": defineQueryTool({
    title: 'Count notes',
    description: \`Counts open notes: "})," and "});" are only text here.\`,
    input: z.object({}),
    output: total,
    run: (): Promise<NoteTotal> => countNotes({ days: MAX_AGE_IN_DAYS }),
  }),
`;

const HAND_WRITTEN_TAIL = `});

export type NotesTools = typeof mcpTools;
`;

export const HAND_WRITTEN_FILE = `${HAND_WRITTEN_IMPORTS}${HAND_WRITTEN_BODY}${HAND_WRITTEN_TAIL}`;

export const HAND_WRITTEN_FILE_WITH_LIST = `${HAND_WRITTEN_IMPORTS}import { listQuery } from "./services/queries/list-query";
${HAND_WRITTEN_BODY}${LIST_TOOL_ENTRY}${HAND_WRITTEN_TAIL}`;

export const CATALOG_WITH_LIST_TOOL = `{
  "stability": "experimental",
  "description": "Notes",
  "nav": {
    "notes.home": {
      "stability": "experimental",
      "description": "Notes link in the sidebar"
    }
  },
  "mcpTools": {
    "notes.list": {
      "stability": "experimental",
      "description": "Lists the note records of the organization, newest first."
    }
  }
}
`;

export const LIST_TOOL_OUTPUT = `created src/features/notes/services/queries/list-query.ts
created src/features/notes/contracts/notes.types.ts
created src/features/notes/mcp-tools.ts
updated src/features/notes/extension-points.json

Next steps:
  Edit notes.list in src/features/notes/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read
  Every member can use notes.list; to limit it, add permission: "<key>" to it in src/features/notes/mcp-tools.ts
  Serve the tool to AI apps: npx gato add mcp
  npm run verify

Tests for the test-writer:
  isolation src/features/notes/services/__tests__/notes-isolation.integration.test.ts: listQuery, notes.list
  unit src/features/notes/__tests__/mcp-tools.test.ts: notes.list
`;
