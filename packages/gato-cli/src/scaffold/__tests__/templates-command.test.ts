import { describe, expect, it } from "vitest";
import { commandTemplate } from "../templates/command.js";
import {
  ARCHIVE_NOTES_COMMAND,
  CREATE_NOTE_COMMAND,
  CREATE_NOTE_COMMAND_WITH_PERMISSION,
  DELETE_NOTE_COMMAND,
  UPDATE_NOTE_COMMAND,
} from "./data-project.js";

const CREATE_REQUEST_COMMAND = `"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createRequestSchema } from "../../contracts/time-off.schemas";

type CreateRequestResult = OperationResult<{ id: string }>;

const createRequest = defineCommand({
  key: "time-off.create-request",
  module: "time-off",
  access: "module",
  input: createRequestSchema,
  failureCode: "time-off.create-request-failed",
  deniedCode: "time-off.create-request-denied",
  invalidInputCode: () => "time-off.create-request-invalid",
  run: async (_input, context): Promise<CreateRequestResult> => {
    const created = await prisma.timeOffRequest.create({
      data: { organizationId: context.organizationId },
      select: { id: true },
    });
    return { success: true, data: created };
  },
});

export async function createRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<CreateRequestResult> {
  return runCommand(createRequest, input, confirmation);
}
`;

function render(
  kind: "create" | "update" | "delete" | "custom",
  name: string,
  options: { model?: string | null; permission?: string | null } = {},
): string {
  return commandTemplate({
    feature: "notes",
    name,
    kind,
    model: options.model === undefined ? "Note" : options.model,
    permission: options.permission ?? null,
  });
}

describe("commandTemplate: create", () => {
  it("renders the exact create command of the notes feature", () => {
    expect(render("create", "create-note")).toBe(CREATE_NOTE_COMMAND);
  });

  it("starts with the use server directive on the first line", () => {
    expect(render("create", "create-note").split("\n")[0]).toBe(
      '"use server";',
    );
  });

  it("goes through runCommand instead of calling run directly", () => {
    const source = render("create", "create-note");
    expect(source).toContain(
      "return runCommand(createNote, input, confirmation);",
    );
    expect(source).not.toContain("createNote.run(");
  });

  it("writes the organization of the context into the created row", () => {
    expect(render("create", "create-note")).toContain(
      "data: { organizationId: context.organizationId },",
    );
  });

  it("uses the feature key for the command key, the module and the error codes of a hyphenated feature", () => {
    expect(
      commandTemplate({
        feature: "time-off",
        name: "create-request",
        kind: "create",
        model: "TimeOffRequest",
        permission: null,
      }),
    ).toBe(CREATE_REQUEST_COMMAND);
  });
});

describe("commandTemplate: update and delete", () => {
  it("renders the exact update command that touches updatedAt and reports a missing row", () => {
    expect(render("update", "update-note")).toBe(UPDATE_NOTE_COMMAND);
  });

  it("renders the exact delete command that reports a missing row", () => {
    expect(render("delete", "delete-note")).toBe(DELETE_NOTE_COMMAND);
  });

  it("filters update and delete by id and organization, never by id alone", () => {
    for (const [kind, name] of [
      ["update", "update-note"],
      ["delete", "delete-note"],
    ] as const) {
      const source = render(kind, name);
      expect(source).toContain(
        "where: { id, organizationId: context.organizationId },",
      );
      expect(source).not.toContain("where: { id },");
    }
  });

  it("returns the not-found code only when nothing matched", () => {
    expect(render("delete", "delete-note")).toContain(
      'if (count === 0) {\n      return failure("notes.delete-note-not-found");\n    }',
    );
    expect(render("update", "update-note")).toContain(
      'if (count === 0) {\n      return failure("notes.update-note-not-found");\n    }',
    );
  });
});

describe("commandTemplate: custom", () => {
  it("renders the exact custom command with no model and no Prisma", () => {
    expect(render("custom", "archive-notes", { model: null })).toBe(
      ARCHIVE_NOTES_COMMAND,
    );
  });

  it("ignores a model for the custom kind", () => {
    expect(render("custom", "archive-notes", { model: "Note" })).toBe(
      ARCHIVE_NOTES_COMMAND,
    );
  });
});

describe("commandTemplate: permission", () => {
  it("adds the permission right after the module access", () => {
    expect(
      render("create", "create-note", { permission: "notes.manage" }),
    ).toBe(CREATE_NOTE_COMMAND_WITH_PERMISSION);
  });

  it("keeps module access when a permission is given", () => {
    const source = render("delete", "delete-note", {
      permission: "notes.manage",
    });
    expect(source).toContain(
      '  access: "module",\n  permission: "notes.manage",\n  input: deleteNoteSchema,\n',
    );
  });
});

describe("commandTemplate: never placeholders or comments", () => {
  it("writes no assembly placeholder and no comment for any kind", () => {
    for (const kind of ["create", "update", "delete", "custom"] as const) {
      const source = render(kind, `${kind}-note`);
      expect(source).not.toMatch(/Gato Project|gato-project|gato_project/);
      expect(source).not.toMatch(/^\s*\/\//m);
      expect(source).not.toContain("failureMessage");
    }
  });
});
