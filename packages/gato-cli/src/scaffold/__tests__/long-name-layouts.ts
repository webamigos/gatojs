import type { commandTemplate } from "../templates/command.js";
import type { queryTemplate } from "../templates/query.js";

type CommandInput = Parameters<typeof commandTemplate>[0];
type QueryInput = Parameters<typeof queryTemplate>[0];

export const LONG_COMMAND_FILES: [CommandInput, string][] = [
  [
    {
      feature: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",
      name: "create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",
      kind: "create",
      model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
      permission: null,
    },
    '"use server";\n\nimport { defineCommand } from "@/shared/lib/commands/define-command";\nimport { runCommand } from "@/shared/lib/commands/run-command";\nimport { prisma } from "@/shared/lib/prisma";\nimport type { OperationResult } from "@/shared/types/common";\nimport { createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema } from "../../contracts/abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.schemas";\n\ntype CreateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult = OperationResult<{\n  id: string;\n}>;\n\nconst createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn = defineCommand({\n  key: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",\n  module: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",\n  access: "module",\n  input: createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema,\n  failureCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-failed",\n  deniedCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-denied",\n  invalidInputCode: () =>\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-invalid",\n  run: async (\n    _input,\n    context,\n  ): Promise<CreateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> => {\n    const created =\n      await prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success: true, data: created };\n  },\n});\n\nexport async function createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<CreateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> {\n  return runCommand(\n    createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn,\n    input,\n    confirmation,\n  );\n}\n',
  ],
  [
    {
      feature: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",
      name: "update-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",
      kind: "update",
      model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
      permission: null,
    },
    '"use server";\n\nimport { failure } from "@/shared/lib/commands/command-errors";\nimport { defineCommand } from "@/shared/lib/commands/define-command";\nimport { runCommand } from "@/shared/lib/commands/run-command";\nimport { prisma } from "@/shared/lib/prisma";\nimport type { OperationResult } from "@/shared/types/common";\nimport { updateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema } from "../../contracts/abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.schemas";\n\ntype UpdateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult = OperationResult<{\n  id: string;\n}>;\n\nconst updateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn = defineCommand({\n  key: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.update-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",\n  module: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",\n  access: "module",\n  input: updateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema,\n  failureCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.update-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-failed",\n  deniedCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.update-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-denied",\n  invalidInputCode: () =>\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.update-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-invalid",\n  run: async (\n    { id },\n    context,\n  ): Promise<UpdateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> => {\n    const { count } =\n      await prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.updateMany(\n        {\n          where: { id, organizationId: context.organizationId },\n          data: { updatedAt: new Date() },\n        },\n      );\n    if (count === 0) {\n      return failure(\n        "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.update-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-not-found",\n      );\n    }\n    return { success: true, data: { id } };\n  },\n});\n\nexport async function updateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<UpdateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> {\n  return runCommand(\n    updateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn,\n    input,\n    confirmation,\n  );\n}\n',
  ],
  [
    {
      feature: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",
      name: "delete-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",
      kind: "delete",
      model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
      permission: null,
    },
    '"use server";\n\nimport { failure } from "@/shared/lib/commands/command-errors";\nimport { defineCommand } from "@/shared/lib/commands/define-command";\nimport { runCommand } from "@/shared/lib/commands/run-command";\nimport { prisma } from "@/shared/lib/prisma";\nimport type { OperationResult } from "@/shared/types/common";\nimport { deleteAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema } from "../../contracts/abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.schemas";\n\ntype DeleteAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult =\n  OperationResult<null>;\n\nconst deleteAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn = defineCommand({\n  key: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.delete-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",\n  module: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",\n  access: "module",\n  input: deleteAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema,\n  failureCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.delete-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-failed",\n  deniedCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.delete-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-denied",\n  invalidInputCode: () =>\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.delete-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-invalid",\n  run: async (\n    { id },\n    context,\n  ): Promise<DeleteAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> => {\n    const { count } =\n      await prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.deleteMany(\n        {\n          where: { id, organizationId: context.organizationId },\n        },\n      );\n    if (count === 0) {\n      return failure(\n        "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.delete-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-not-found",\n      );\n    }\n    return { success: true, data: null };\n  },\n});\n\nexport async function deleteAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<DeleteAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> {\n  return runCommand(\n    deleteAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn,\n    input,\n    confirmation,\n  );\n}\n',
  ],
  [
    {
      feature: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",
      name: "custom-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",
      kind: "custom",
      model: null,
      permission: null,
    },
    '"use server";\n\nimport { defineCommand } from "@/shared/lib/commands/define-command";\nimport { runCommand } from "@/shared/lib/commands/run-command";\nimport type { OperationResult } from "@/shared/types/common";\nimport { customAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema } from "../../contracts/abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.schemas";\n\ntype CustomAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult =\n  OperationResult<null>;\n\nconst customAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn = defineCommand({\n  key: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.custom-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",\n  module: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",\n  access: "module",\n  input: customAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema,\n  failureCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.custom-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-failed",\n  deniedCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.custom-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-denied",\n  invalidInputCode: () =>\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.custom-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-invalid",\n  run: async (): Promise<CustomAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> => ({\n    success: true,\n    data: null,\n  }),\n});\n\nexport async function customAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<CustomAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> {\n  return runCommand(\n    customAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn,\n    input,\n    confirmation,\n  );\n}\n',
  ],
  [
    {
      feature: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",
      name: "create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",
      kind: "create",
      model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
      permission: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.manage",
    },
    '"use server";\n\nimport { defineCommand } from "@/shared/lib/commands/define-command";\nimport { runCommand } from "@/shared/lib/commands/run-command";\nimport { prisma } from "@/shared/lib/prisma";\nimport type { OperationResult } from "@/shared/types/common";\nimport { createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema } from "../../contracts/abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.schemas";\n\ntype CreateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult = OperationResult<{\n  id: string;\n}>;\n\nconst createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn = defineCommand({\n  key: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn",\n  module: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",\n  access: "module",\n  permission: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.manage",\n  input: createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnSchema,\n  failureCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-failed",\n  deniedCode:\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-denied",\n  invalidInputCode: () =>\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.create-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-invalid",\n  run: async (\n    _input,\n    context,\n  ): Promise<CreateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> => {\n    const created =\n      await prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success: true, data: created };\n  },\n});\n\nexport async function createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<CreateAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnResult> {\n  return runCommand(\n    createAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmn,\n    input,\n    confirmation,\n  );\n}\n',
  ],
  [
    {
      feature: "notes",
      name: "archive-notes-older-than-a-year",
      kind: "custom",
      model: null,
      permission: null,
    },
    '"use server";\n\nimport { defineCommand } from "@/shared/lib/commands/define-command";\nimport { runCommand } from "@/shared/lib/commands/run-command";\nimport type { OperationResult } from "@/shared/types/common";\nimport { archiveNotesOlderThanAYearSchema } from "../../contracts/notes.schemas";\n\ntype ArchiveNotesOlderThanAYearResult = OperationResult<null>;\n\nconst archiveNotesOlderThanAYear = defineCommand({\n  key: "notes.archive-notes-older-than-a-year",\n  module: "notes",\n  access: "module",\n  input: archiveNotesOlderThanAYearSchema,\n  failureCode: "notes.archive-notes-older-than-a-year-failed",\n  deniedCode: "notes.archive-notes-older-than-a-year-denied",\n  invalidInputCode: () => "notes.archive-notes-older-than-a-year-invalid",\n  run: async (): Promise<ArchiveNotesOlderThanAYearResult> => ({\n    success: true,\n    data: null,\n  }),\n});\n\nexport async function archiveNotesOlderThanAYearCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<ArchiveNotesOlderThanAYearResult> {\n  return runCommand(archiveNotesOlderThanAYear, input, confirmation);\n}\n',
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
      permission: null,
    },
    '"use server";\n\nimport { failure } from "@/shared/lib/commands/command-errors";\nimport { defineCommand } from "@/shared/lib/commands/define-command";\nimport { runCommand } from "@/shared/lib/commands/run-command";\nimport { prisma } from "@/shared/lib/prisma";\nimport type { OperationResult } from "@/shared/types/common";\nimport { updateNoteSchema } from "../../contracts/notes.schemas";\n\ntype UpdateNoteResult = OperationResult<{ id: string }>;\n\nconst updateNote = defineCommand({\n  key: "notes.update-note",\n  module: "notes",\n  access: "module",\n  input: updateNoteSchema,\n  failureCode: "notes.update-note-failed",\n  deniedCode: "notes.update-note-denied",\n  invalidInputCode: () => "notes.update-note-invalid",\n  run: async ({ id }, context): Promise<UpdateNoteResult> => {\n    const { count } =\n      await prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.updateMany(\n        {\n          where: { id, organizationId: context.organizationId },\n          data: { updatedAt: new Date() },\n        },\n      );\n    if (count === 0) {\n      return failure("notes.update-note-not-found");\n    }\n    return { success: true, data: { id } };\n  },\n});\n\nexport async function updateNoteCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<UpdateNoteResult> {\n  return runCommand(updateNote, input, confirmation);\n}\n',
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
      permission: null,
    },
    '"use server";\n\nimport { failure } from "@/shared/lib/commands/command-errors";\nimport { defineCommand } from "@/shared/lib/commands/define-command";\nimport { runCommand } from "@/shared/lib/commands/run-command";\nimport { prisma } from "@/shared/lib/prisma";\nimport type { OperationResult } from "@/shared/types/common";\nimport { deleteNoteSchema } from "../../contracts/notes.schemas";\n\ntype DeleteNoteResult = OperationResult<null>;\n\nconst deleteNote = defineCommand({\n  key: "notes.delete-note",\n  module: "notes",\n  access: "module",\n  input: deleteNoteSchema,\n  failureCode: "notes.delete-note-failed",\n  deniedCode: "notes.delete-note-denied",\n  invalidInputCode: () => "notes.delete-note-invalid",\n  run: async ({ id }, context): Promise<DeleteNoteResult> => {\n    const { count } =\n      await prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.deleteMany(\n        {\n          where: { id, organizationId: context.organizationId },\n        },\n      );\n    if (count === 0) {\n      return failure("notes.delete-note-not-found");\n    }\n    return { success: true, data: null };\n  },\n});\n\nexport async function deleteNoteCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<DeleteNoteResult> {\n  return runCommand(deleteNote, input, confirmation);\n}\n',
  ],
];

export const LONG_QUERY_FILES: [QueryInput, string][] = [
  [
    {
      feature: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",
      name: "list-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-op",
      kind: "list",
      model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
    },
    'import "server-only";\n\nimport { requireModuleAccess } from "@/shared/lib/auth/require-module-access";\nimport { prisma } from "@/shared/lib/prisma";\nimport type { AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwxRow } from "../../contracts/abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.types";\n\nexport async function listAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpQuery(): Promise<\n  AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwxRow[]\n> {\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",\n  );\n  return prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.findMany({\n    where: { organizationId },\n    orderBy: { createdAt: "desc" },\n    select: { id: true, createdAt: true, updatedAt: true },\n  });\n}\n',
  ],
  [
    {
      feature: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",
      name: "get-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opq",
      kind: "get",
      model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
    },
    'import "server-only";\n\nimport { requireModuleAccess } from "@/shared/lib/auth/require-module-access";\nimport { idSchema } from "@/shared/lib/ids";\nimport { prisma } from "@/shared/lib/prisma";\nimport type { AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwxRow } from "../../contracts/abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.types";\n\nexport async function getAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqQuery(\n  id: string,\n): Promise<AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwxRow | null> {\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",\n  );\n  const parsed = idSchema.safeParse(id);\n  if (!parsed.success) {\n    return null;\n  }\n  return prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.findFirst({\n    where: { id: parsed.data, organizationId },\n    select: { id: true, createdAt: true, updatedAt: true },\n  });\n}\n',
  ],
];

export const RESULT_TYPE_LAYOUTS: [CommandInput, string][] = [
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcd",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdResult = OperationResult<{ id: string }>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcde",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdeResult = OperationResult<{ id: string }>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdef",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefResult = OperationResult<{ id: string }>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefg",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefgResult = OperationResult<{ id: string }>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefgh",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghResult = OperationResult<{ id: string }>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghi",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghiResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghij",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijk",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijkResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijkl",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklm",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmn",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmno",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnoResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnop",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopq",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqr",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrsResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwResult = OperationResult<{\n  id: string;\n}>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwx",
      kind: "create",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxResult =\n  OperationResult<{ id: string }>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcd",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcde",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdeResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdef",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefg",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefgResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefgh",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghi",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghiResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghij",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijk",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijkResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijkl",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklm",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmn",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmno",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnoResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnop",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopq",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqr",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrResult = OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrsResult =\n  OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstResult =\n  OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuResult =\n  OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvResult =\n  OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwResult =\n  OperationResult<null>;\n\nconst ",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwx",
      kind: "delete",
      model: "Note",
      permission: null,
    },
    "\n\ntype AbcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxResult =\n  OperationResult<null>;\n\nconst ",
  ],
];

export const PRISMA_CALL_LAYOUTS: [CommandInput, string][] = [
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyza",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyza.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzab",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzab.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabc",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabc.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcd",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcd.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcde",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcde.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdef",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcdef.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefg",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcdefg.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefgh",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcdefgh.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghi",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghi.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghij",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghij.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijk",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijk.create({\n      data: { organizationId: context.organizationId },\n      select: { id: true },\n    });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijkl",
      permission: null,
    },
    "\n    const created = await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijkl.create(\n      {\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      },\n    );\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklm",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklm.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmn",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmn.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmno",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmno.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnop",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnop.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopq",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopq.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqr",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqr.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "create-note",
      kind: "create",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw",
      permission: null,
    },
    "\n    const created =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw.create({\n        data: { organizationId: context.organizationId },\n        select: { id: true },\n      });\n    return { success",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyza",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyza.updateMany({\n      where: { id, organizationId: context.organizationId },\n      data: { updatedAt: new Date() },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzab",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzab.updateMany({\n      where: { id, organizationId: context.organizationId },\n      data: { updatedAt: new Date() },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabc",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzabc.updateMany({\n      where: { id, organizationId: context.organizationId },\n      data: { updatedAt: new Date() },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcd",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzabcd.updateMany({\n      where: { id, organizationId: context.organizationId },\n      data: { updatedAt: new Date() },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcde",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzabcde.updateMany({\n      where: { id, organizationId: context.organizationId },\n      data: { updatedAt: new Date() },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdef",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzabcdef.updateMany(\n      {\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      },\n    );\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefg",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefg.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefgh",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefgh.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghi",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghi.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghij",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghij.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijk",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijk.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijkl",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijkl.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklm",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklm.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmn",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmn.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmno",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmno.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnop",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnop.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopq",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopq.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqr",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqr.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu.updateMany({\n        where: { id, organizationId: context.organizationId },\n        data: { updatedAt: new Date() },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv.updateMany(\n        {\n          where: { id, organizationId: context.organizationId },\n          data: { updatedAt: new Date() },\n        },\n      );\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "update-note",
      kind: "update",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw.updateMany(\n        {\n          where: { id, organizationId: context.organizationId },\n          data: { updatedAt: new Date() },\n        },\n      );\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyza",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyza.deleteMany({\n      where: { id, organizationId: context.organizationId },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzab",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzab.deleteMany({\n      where: { id, organizationId: context.organizationId },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabc",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzabc.deleteMany({\n      where: { id, organizationId: context.organizationId },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcd",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzabcd.deleteMany({\n      where: { id, organizationId: context.organizationId },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcde",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzabcde.deleteMany({\n      where: { id, organizationId: context.organizationId },\n    });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdef",
      permission: null,
    },
    "\n    const { count } = await prisma.mabcdefghijklmnopqrstuvwxyzabcdef.deleteMany(\n      {\n        where: { id, organizationId: context.organizationId },\n      },\n    );\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefg",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefg.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefgh",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefgh.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghi",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghi.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghij",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghij.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijk",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijk.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijkl",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijkl.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklm",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklm.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmn",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmn.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmno",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmno.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnop",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnop.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopq",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopq.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqr",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqr.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrs.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu.deleteMany({\n        where: { id, organizationId: context.organizationId },\n      });\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv.deleteMany(\n        {\n          where: { id, organizationId: context.organizationId },\n        },\n      );\n    if (count === 0)",
  ],
  [
    {
      feature: "notes",
      name: "delete-note",
      kind: "delete",
      model: "Mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw",
      permission: null,
    },
    "\n    const { count } =\n      await prisma.mabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw.deleteMany(\n        {\n          where: { id, organizationId: context.organizationId },\n        },\n      );\n    if (count === 0)",
  ],
];

export const SCHEMA_LAYOUTS: [
  { schemaName: string; withId: boolean },
  string,
][] = [
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabSchema = z.object({ id: idSchema });\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcSchema = z.object({ id: idSchema });\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdSchema = z.object({ id: idSchema });\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdeSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdeSchema = z.object({ id: idSchema });\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefgSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefgSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghiSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghiSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijkSchema", withId: true },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijkSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnoSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnoSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrsSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrsSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvSchema = z.object({\n  id: idSchema,\n});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwSchema = z.object(\n  { id: idSchema },\n);\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxSchema =\n  z.object({ id: idSchema });\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxySchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxySchema =\n  z.object({ id: idSchema });\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzSchema =\n  z.object({ id: idSchema });\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzaSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzaSchema =\n  z.object({ id: idSchema });\n',
  ],
  [
    {
      schemaName:
        "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabSchema =\n  z.object({ id: idSchema });\n',
  ],
  [
    {
      schemaName:
        "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcSchema =\n  z.object({ id: idSchema });\n',
  ],
  [
    {
      schemaName:
        "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdSchema",
      withId: true,
    },
    'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdSchema =\n  z.object({ id: idSchema });\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabSchema = z.object({});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcSchema = z.object({});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdSchema = z.object({});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdeSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdeSchema = z.object({});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefSchema = z.object({});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefgSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefgSchema = z.object({});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghSchema = z.object({});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghiSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghiSchema = z.object({});\n',
  ],
  [
    { schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijSchema", withId: false },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijkSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijkSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnoSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnoSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrsSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrsSchema = z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstSchema = z.object(\n  {},\n);\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuSchema = z.object(\n  {},\n);\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvSchema = z.object(\n  {},\n);\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwSchema = z.object(\n  {},\n);\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxSchema =\n  z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxySchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxySchema =\n  z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzSchema =\n  z.object({});\n',
  ],
  [
    {
      schemaName: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzaSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzaSchema =\n  z.object({});\n',
  ],
  [
    {
      schemaName:
        "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabSchema =\n  z.object({});\n',
  ],
  [
    {
      schemaName:
        "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcSchema =\n  z.object({});\n',
  ],
  [
    {
      schemaName:
        "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdSchema",
      withId: false,
    },
    'import { z } from "zod";\n\nexport const abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdSchema =\n  z.object({});\n',
  ],
];

export const QUERY_SIGNATURE_LAYOUTS: [QueryInput, string][] = [
  [
    { feature: "notes", name: "abcdefghijklmn", kind: "list", model: "Note" },
    "\nexport async function abcdefghijklmnQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    { feature: "notes", name: "abcdefghijklmno", kind: "list", model: "Note" },
    "\nexport async function abcdefghijklmnoQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    { feature: "notes", name: "abcdefghijklmnop", kind: "list", model: "Note" },
    "\nexport async function abcdefghijklmnopQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopq",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqr",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrs",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrsQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrst",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstu",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuv",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvw",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwx",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxy",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyz",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyza",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzaQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzab",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabc",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcQuery(): Promise<NoteRow[]> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcd",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcde",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdeQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdef",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefg",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefgQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefgh",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghi",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghiQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghij",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijk",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijkQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijkl",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijklQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklm",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijklmQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmn",
      kind: "list",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijklmnQuery(): Promise<\n  NoteRow[]\n> {\n  const",
  ],
  [
    { feature: "notes", name: "abcdefghijklmn", kind: "get", model: "Note" },
    "\nexport async function abcdefghijklmnQuery(id: string): Promise<NoteRow | null> {\n  const",
  ],
  [
    { feature: "notes", name: "abcdefghijklmno", kind: "get", model: "Note" },
    "\nexport async function abcdefghijklmnoQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    { feature: "notes", name: "abcdefghijklmnop", kind: "get", model: "Note" },
    "\nexport async function abcdefghijklmnopQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    { feature: "notes", name: "abcdefghijklmnopq", kind: "get", model: "Note" },
    "\nexport async function abcdefghijklmnopqQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqr",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrs",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrsQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrst",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstu",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuv",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvw",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwx",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxy",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyz",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyza",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzaQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzab",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabc",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcd",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcde",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdeQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdef",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefg",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefgQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefgh",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghi",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghiQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghij",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijk",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijkQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijkl",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijklQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklm",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijklmQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
  [
    {
      feature: "notes",
      name: "abcdefghijklmnopqrstuvwxyzabcdefghijklmn",
      kind: "get",
      model: "Note",
    },
    "\nexport async function abcdefghijklmnopqrstuvwxyzabcdefghijklmnQuery(\n  id: string,\n): Promise<NoteRow | null> {\n  const",
  ],
];

export const QUERY_GUARD_LAYOUTS: [QueryInput, string][] = [
  [
    {
      feature: "abcdefghijklmnopqr",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess("abcdefghijklmnopqr");\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrs",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess("abcdefghijklmnopqrs");\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrst",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess("abcdefghijklmnopqrst");\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrstu",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess("abcdefghijklmnopqrstu");\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrstuv",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghijklmnopqrstuv",\n  );\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrstuvw",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghijklmnopqrstuvw",\n  );\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrstuvwx",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghijklmnopqrstuvwx",\n  );\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrstuvwxy",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghijklmnopqrstuvwxy",\n  );\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrstuvwxyz",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghijklmnopqrstuvwxyz",\n  );\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrstuvwxyza",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghijklmnopqrstuvwxyza",\n  );\n',
  ],
  [
    {
      feature: "abcdefghijklmnopqrstuvwxyzab",
      name: "list-rows",
      kind: "list",
      model: "Note",
    },
    '\n  const { organizationId } = await requireModuleAccess(\n    "abcdefghijklmnopqrstuvwxyzab",\n  );\n',
  ],
];
