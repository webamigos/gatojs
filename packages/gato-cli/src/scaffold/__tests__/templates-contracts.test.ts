import { describe, expect, it } from "vitest";
import { addInputSchema, addRowType } from "../templates/contracts.js";
import { NOTE_ROW_TYPE, TAG_ROW_TYPE } from "./data-project.js";

const CREATE_SCHEMA_FILE =
  'import { z } from "zod";\n\nexport const createNoteSchema = z.object({});\n';

const DELETE_SCHEMA_FILE =
  'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const deleteNoteSchema = z.object({ id: idSchema });\n';

const CREATE_AND_DELETE_SCHEMA_FILE =
  'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const createNoteSchema = z.object({});\n\nexport const deleteNoteSchema = z.object({ id: idSchema });\n';

describe("addRowType", () => {
  it("creates the row type of the model with the fixed columns", () => {
    expect(addRowType(null, "Note")).toBe(NOTE_ROW_TYPE);
  });

  it("keeps a file that already declares the row type unchanged", () => {
    expect(addRowType(NOTE_ROW_TYPE, "Note")).toBe(NOTE_ROW_TYPE);
  });

  it("keeps a hand-edited row type instead of adding a second one", () => {
    const edited =
      "export type NoteRow = {\n  id: string;\n  title: string;\n};\n";
    expect(addRowType(edited, "Note")).toBe(edited);
  });

  it("treats an interface with the row name as already declared", () => {
    const edited = "export interface NoteRow {\n  id: string;\n}\n";
    expect(addRowType(edited, "Note")).toBe(edited);
  });

  it("appends the row type of another model after one empty line", () => {
    expect(addRowType(NOTE_ROW_TYPE, "Tag")).toBe(
      `${NOTE_ROW_TYPE}\n${TAG_ROW_TYPE}`,
    );
  });

  it("does not mistake a longer type name for the row type", () => {
    const previous =
      "export type NoteRowFilter = {\n  archived: boolean;\n};\n";
    expect(addRowType(previous, "Note")).toBe(`${previous}\n${NOTE_ROW_TYPE}`);
  });
});

describe("addInputSchema", () => {
  it("creates the schemas file with the zod import and an empty object schema", () => {
    expect(
      addInputSchema(null, { schemaName: "createNoteSchema", withId: false }),
    ).toBe(CREATE_SCHEMA_FILE);
  });

  it("creates the schemas file with the idSchema import for a schema with an id", () => {
    expect(
      addInputSchema(null, { schemaName: "deleteNoteSchema", withId: true }),
    ).toBe(DELETE_SCHEMA_FILE);
  });

  it("adds the missing idSchema import after the existing imports and appends the schema", () => {
    expect(
      addInputSchema(CREATE_SCHEMA_FILE, {
        schemaName: "deleteNoteSchema",
        withId: true,
      }),
    ).toBe(CREATE_AND_DELETE_SCHEMA_FILE);
  });

  it("does not repeat imports that are already there", () => {
    expect(
      addInputSchema(CREATE_AND_DELETE_SCHEMA_FILE, {
        schemaName: "updateNoteSchema",
        withId: true,
      }),
    ).toBe(
      `${CREATE_AND_DELETE_SCHEMA_FILE}\nexport const updateNoteSchema = z.object({ id: idSchema });\n`,
    );
  });

  it("appends a schema without an id and adds no idSchema import", () => {
    expect(
      addInputSchema(CREATE_SCHEMA_FILE, {
        schemaName: "archiveNotesSchema",
        withId: false,
      }),
    ).toBe(
      'import { z } from "zod";\n\nexport const createNoteSchema = z.object({});\n\nexport const archiveNotesSchema = z.object({});\n',
    );
  });

  it("keeps an existing schema with the same name, even when edited by hand", () => {
    const edited =
      'import { z } from "zod";\n\nexport const createNoteSchema = z.object({ title: z.string() });\n';
    expect(
      addInputSchema(edited, { schemaName: "createNoteSchema", withId: false }),
    ).toBe(edited);
  });
});
