import { makeTempDir } from "../../__tests__/helpers.js";
import { FIXTURE_STATE, writeProjectFile } from "./fixture-project.js";

export const ORGANIZATIONS_PRISMA = `model Organization {
  id   String @id @default(uuid(7)) @db.Uuid
  name String

  notes Note[]

  @@map("organizations")
}
`;

export const NOTE_BLOCK = `model Note {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("notes")
}
`;

export const TAG_BLOCK = `model Tag {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  // gato:relations:start
  // gato:relations:end

  @@index([organizationId])
  @@map("tags")
}
`;

export const NOTE_WITH_TITLE_BLOCK = `model Note {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz
  title          String
  body           String?

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("notes")
}
`;

export const NOTE_WITH_OPTIONAL_BLOCK = `model Note {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz
  body           String?
  pinned         Boolean  @default(false)

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("notes")
}
`;

export const FEATURE_MODULE = `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "notes",
  nav: [
    {
      id: "notes.home",
      href: "/notes",
      labelKey: "nav",
      icon: "box",
      order: 100,
    },
  ],
  routePrefixes: ["/notes"],
  commands: [],
});
`;

export const MODULE_WITH_PERMISSION = `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "notes",
  nav: [
    {
      id: "notes.home",
      href: "/notes",
      labelKey: "nav",
      icon: "box",
      order: 100,
    },
  ],
  routePrefixes: ["/notes"],
  commands: [],
  permissions: {
    "notes.manage": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage",
    },
  },
});
`;

export const FEATURE_MESSAGES =
  '{\n  "nav": "Notes",\n  "title": "Notes",\n  "empty": "No notes yet"\n}\n';

export const FEATURE_CATALOG =
  '{\n  "stability": "experimental",\n  "description": "Notes",\n  "nav": {\n    "notes.home": {\n      "stability": "experimental",\n      "description": "Notes link in the sidebar"\n    }\n  }\n}\n';

export const NOTE_ROW_TYPE =
  "export type NoteRow = {\n  id: string;\n  createdAt: Date;\n  updatedAt: Date;\n};\n";

export const TAG_ROW_TYPE =
  "export type TagRow = {\n  id: string;\n  createdAt: Date;\n  updatedAt: Date;\n};\n";

export const LIST_NOTES_QUERY = `import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import type { NoteRow } from "../../contracts/notes.types";

export async function listNotesQuery(): Promise<NoteRow[]> {
  const { organizationId } = await requireModuleAccess("notes");
  return prisma.note.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, updatedAt: true },
  });
}
`;

export const GET_NOTE_QUERY = `import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { idSchema } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { NoteRow } from "../../contracts/notes.types";

export async function getNoteQuery(id: string): Promise<NoteRow | null> {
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

export const CREATE_NOTE_COMMAND = `"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createNoteSchema } from "../../contracts/notes.schemas";

type CreateNoteResult = OperationResult<{ id: string }>;

const createNote = defineCommand({
  key: "notes.create-note",
  module: "notes",
  access: "module",
  input: createNoteSchema,
  failureCode: "notes.create-note-failed",
  deniedCode: "notes.create-note-denied",
  invalidInputCode: () => "notes.create-note-invalid",
  events: ["notes.created"],
  run: async (_input, context, emit): Promise<CreateNoteResult> => {
    const created = await prisma.note.create({
      data: { organizationId: context.organizationId },
      select: { id: true },
    });
    emit("notes.created", { noteId: created.id });
    return { success: true, data: created };
  },
});

export async function createNoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<CreateNoteResult> {
  return runCommand(createNote, input, confirmation);
}
`;

export const CREATE_NOTE_COMMAND_WITH_PERMISSION = `"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createNoteSchema } from "../../contracts/notes.schemas";

type CreateNoteResult = OperationResult<{ id: string }>;

const createNote = defineCommand({
  key: "notes.create-note",
  module: "notes",
  access: "module",
  permission: "notes.manage",
  input: createNoteSchema,
  failureCode: "notes.create-note-failed",
  deniedCode: "notes.create-note-denied",
  invalidInputCode: () => "notes.create-note-invalid",
  events: ["notes.created"],
  run: async (_input, context, emit): Promise<CreateNoteResult> => {
    const created = await prisma.note.create({
      data: { organizationId: context.organizationId },
      select: { id: true },
    });
    emit("notes.created", { noteId: created.id });
    return { success: true, data: created };
  },
});

export async function createNoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<CreateNoteResult> {
  return runCommand(createNote, input, confirmation);
}
`;

export const UPDATE_NOTE_COMMAND = `"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateNoteSchema } from "../../contracts/notes.schemas";

type UpdateNoteResult = OperationResult<{ id: string }>;

const updateNote = defineCommand({
  key: "notes.update-note",
  module: "notes",
  access: "module",
  input: updateNoteSchema,
  failureCode: "notes.update-note-failed",
  deniedCode: "notes.update-note-denied",
  invalidInputCode: () => "notes.update-note-invalid",
  events: ["notes.updated"],
  run: async ({ id }, context, emit): Promise<UpdateNoteResult> => {
    const { count } = await prisma.note.updateMany({
      where: { id, organizationId: context.organizationId },
      data: { updatedAt: new Date() },
    });
    if (count === 0) {
      return failure("notes.update-note-not-found");
    }
    emit("notes.updated", { noteId: id });
    return { success: true, data: { id } };
  },
});

export async function updateNoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<UpdateNoteResult> {
  return runCommand(updateNote, input, confirmation);
}
`;

export const DELETE_NOTE_COMMAND = `"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { deleteNoteSchema } from "../../contracts/notes.schemas";

type DeleteNoteResult = OperationResult<null>;

const deleteNote = defineCommand({
  key: "notes.delete-note",
  module: "notes",
  access: "module",
  input: deleteNoteSchema,
  failureCode: "notes.delete-note-failed",
  deniedCode: "notes.delete-note-denied",
  invalidInputCode: () => "notes.delete-note-invalid",
  events: ["notes.deleted"],
  run: async ({ id }, context, emit): Promise<DeleteNoteResult> => {
    const { count } = await prisma.note.deleteMany({
      where: { id, organizationId: context.organizationId },
    });
    if (count === 0) {
      return failure("notes.delete-note-not-found");
    }
    emit("notes.deleted", { noteId: id });
    return { success: true, data: null };
  },
});

export async function deleteNoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<DeleteNoteResult> {
  return runCommand(deleteNote, input, confirmation);
}
`;

export const ARCHIVE_NOTES_COMMAND = `"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { archiveNotesSchema } from "../../contracts/notes.schemas";

type ArchiveNotesResult = OperationResult<null>;

const archiveNotes = defineCommand({
  key: "notes.archive-notes",
  module: "notes",
  access: "module",
  input: archiveNotesSchema,
  failureCode: "notes.archive-notes-failed",
  deniedCode: "notes.archive-notes-denied",
  invalidInputCode: () => "notes.archive-notes-invalid",
  run: async (): Promise<ArchiveNotesResult> => ({ success: true, data: null }),
});

export async function archiveNotesCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<ArchiveNotesResult> {
  return runCommand(archiveNotes, input, confirmation);
}
`;

export const REMIND_NOTES_COMMAND = `"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { remindNotesSchema } from "../../contracts/notes.schemas";

type RemindNotesResult = OperationResult<null>;

const remindNotes = defineCommand({
  key: "notes.remind-notes",
  module: "notes",
  access: "module",
  input: remindNotesSchema,
  failureCode: "notes.remind-notes-failed",
  deniedCode: "notes.remind-notes-denied",
  invalidInputCode: () => "notes.remind-notes-invalid",
  events: ["notes.reminder-sent"],
  run: async (_input, _context, emit): Promise<RemindNotesResult> => {
    emit("notes.reminder-sent", {});
    return { success: true, data: null };
  },
});

export async function remindNotesCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<RemindNotesResult> {
  return runCommand(remindNotes, input, confirmation);
}
`;

export type DataProjectOptions = {
  notesPrisma?: string | null;
  moduleSource?: string;
  englishMessages?: string;
  files?: Record<string, string>;
};

const FEATURE_FILES = [
  "src/features/notes/**",
  "src/app/[locale]/(app)/notes/**",
];

export async function makeDataProject(
  options: DataProjectOptions = {},
): Promise<string> {
  const dir = await makeTempDir("gato-data-");
  const notesPrisma =
    options.notesPrisma === undefined ? NOTE_BLOCK : options.notesPrisma;
  const state = {
    ...FIXTURE_STATE,
    projectModules: {
      notes: {
        manifest: {
          name: "notes",
          version: "0.1.0",
          description: "Notes",
          requires: [],
          files:
            notesPrisma === null
              ? FEATURE_FILES
              : [...FEATURE_FILES, "prisma/schema/notes.prisma"],
          schemaRelations:
            notesPrisma === null
              ? []
              : [{ model: "Organization", field: "notes Note[]" }],
        },
      },
    },
  };
  await writeProjectFile(
    dir,
    ".gato/state.json",
    `${JSON.stringify(state, null, 2)}\n`,
  );
  await writeProjectFile(
    dir,
    "src/features/notes/module.ts",
    options.moduleSource ?? FEATURE_MODULE,
  );
  await writeProjectFile(
    dir,
    "src/features/notes/i18n/en.json",
    options.englishMessages ?? FEATURE_MESSAGES,
  );
  await writeProjectFile(
    dir,
    "src/features/notes/i18n/pl.json",
    FEATURE_MESSAGES,
  );
  await writeProjectFile(
    dir,
    "src/features/notes/extension-points.json",
    FEATURE_CATALOG,
  );
  await writeProjectFile(
    dir,
    "src/app/[locale]/(app)/notes/page.tsx",
    "export default function NotesPage() {\n  return null;\n}\n",
  );
  await writeProjectFile(
    dir,
    "prisma/schema/organizations.prisma",
    ORGANIZATIONS_PRISMA,
  );
  if (notesPrisma !== null) {
    await writeProjectFile(dir, "prisma/schema/notes.prisma", notesPrisma);
  }
  for (const [path, content] of Object.entries(options.files ?? {})) {
    await writeProjectFile(dir, path, content);
  }
  return dir;
}
