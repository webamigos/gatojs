import { describe, expect, it } from "vitest";
import { detectQuery } from "../query-file.js";

const LIST_SOURCE = `import "server-only";

import { prisma } from "@/shared/lib/prisma";

export async function listNotesQuery(): Promise<NoteRow[]> {
  return [];
}
`;

const GET_SOURCE = `import "server-only";

export async function getNoteQuery(id: string): Promise<NoteRow | null> {
  return null;
}
`;

describe("detectQuery", () => {
  it("reads an empty parameter list as a list query", () => {
    expect(detectQuery(LIST_SOURCE, "listNotesQuery")).toEqual({
      kind: "list",
    });
  });

  it("reads a single id: string parameter as a get query", () => {
    expect(detectQuery(GET_SOURCE, "getNoteQuery")).toEqual({ kind: "get" });
  });

  it("reads a function without async and without a return type", () => {
    expect(
      detectQuery(
        "export function getNoteQuery(id: string) {}\n",
        "getNoteQuery",
      ),
    ).toEqual({ kind: "get" });
    expect(
      detectQuery("export function listNotesQuery() {}\n", "listNotesQuery"),
    ).toEqual({ kind: "list" });
  });

  it("ignores spaces inside an empty parameter list", () => {
    expect(
      detectQuery("export function listNotesQuery( ) {}", "listNotesQuery"),
    ).toEqual({ kind: "list" });
  });

  it("looks at the named export only", () => {
    const source = `${LIST_SOURCE}\n${GET_SOURCE}`;
    expect(detectQuery(source, "getNoteQuery")).toEqual({ kind: "get" });
    expect(detectQuery(source, "listNotesQuery")).toEqual({ kind: "list" });
  });

  it("returns null when the export is missing", () => {
    expect(detectQuery(LIST_SOURCE, "getNoteQuery")).toBeNull();
  });

  it("returns null for an id of another type", () => {
    expect(
      detectQuery(
        "export async function getNoteQuery(id: number) {}\n",
        "getNoteQuery",
      ),
    ).toBeNull();
  });

  it("returns null for a parameter that is not named id", () => {
    expect(
      detectQuery(
        "export async function getNoteQuery(noteId: string) {}\n",
        "getNoteQuery",
      ),
    ).toBeNull();
  });

  it("returns null for two parameters", () => {
    expect(
      detectQuery(
        "export async function listNotesQuery(page: number, size: number) {}\n",
        "listNotesQuery",
      ),
    ).toBeNull();
  });

  it("returns null for an optional or defaulted parameter", () => {
    expect(
      detectQuery(
        "export async function listNotesQuery(page?: number) {}\n",
        "listNotesQuery",
      ),
    ).toBeNull();
  });

  it("does not take an export that only starts with the name", () => {
    expect(
      detectQuery(
        "export async function getNoteQueryCached(id: string) {}\n",
        "getNoteQuery",
      ),
    ).toBeNull();
  });

  it.each([
    ["a line comment", "// export function getNoteQuery(id: string) {}\n"],
    ["a block comment", "/* export function getNoteQuery(id: string) {} */\n"],
    ["text", "const old = `export function getNoteQuery(id: string) {}`;\n"],
  ])("does not read a signature in %s", (_name, before) => {
    expect(detectQuery(before, "getNoteQuery")).toBeNull();
    expect(
      detectQuery(
        `${before}export async function getNoteQuery(filter: NoteFilter) {}\n`,
        "getNoteQuery",
      ),
    ).toBeNull();
    expect(
      detectQuery(
        `${before}export async function getNoteQuery() {}\n`,
        "getNoteQuery",
      ),
    ).toEqual({ kind: "list" });
  });
});
