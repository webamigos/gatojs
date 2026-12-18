import { describe, expect, it } from "vitest";
import { queryTemplate } from "../templates/query.js";
import { GET_NOTE_QUERY, LIST_NOTES_QUERY } from "./data-project.js";

const LIST_REQUESTS_QUERY = `import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import type { TimeOffRequestRow } from "../../contracts/time-off.types";

export async function listRequestsQuery(): Promise<TimeOffRequestRow[]> {
  const { organizationId } = await requireModuleAccess("time-off");
  return prisma.timeOffRequest.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, updatedAt: true },
  });
}
`;

describe("queryTemplate: list", () => {
  it("renders the exact list query of the notes feature bound to Note", () => {
    expect(
      queryTemplate({
        feature: "notes",
        name: "list-notes",
        kind: "list",
        model: "Note",
      }),
    ).toBe(LIST_NOTES_QUERY);
  });

  it("uses the camel case Prisma delegate, the feature's contracts file and module key for multi-word names", () => {
    expect(
      queryTemplate({
        feature: "time-off",
        name: "list-requests",
        kind: "list",
        model: "TimeOffRequest",
      }),
    ).toBe(LIST_REQUESTS_QUERY);
  });

  it("checks module access before the first Prisma call and filters by the organization", () => {
    const source = queryTemplate({
      feature: "notes",
      name: "list-notes",
      kind: "list",
      model: "Note",
    });
    const guard = source.indexOf('await requireModuleAccess("notes")');
    const query = source.indexOf("prisma.note.findMany(");
    expect(guard).toBeGreaterThan(-1);
    expect(query).toBeGreaterThan(guard);
    expect(source).toContain("where: { organizationId },");
    expect(source.startsWith('import "server-only";\n')).toBe(true);
  });
});

describe("queryTemplate: get", () => {
  it("renders the exact get query that validates the id and filters by id and organization", () => {
    expect(
      queryTemplate({
        feature: "notes",
        name: "get-note",
        kind: "get",
        model: "Note",
      }),
    ).toBe(GET_NOTE_QUERY);
  });

  it("never looks a row up by id alone", () => {
    const source = queryTemplate({
      feature: "notes",
      name: "get-note",
      kind: "get",
      model: "Note",
    });
    expect(source).toContain("where: { id: parsed.data, organizationId },");
    expect(source).not.toContain("where: { id: parsed.data },");
    expect(source).not.toContain("findUnique(");
  });

  it("checks module access before parsing the id and before Prisma", () => {
    const source = queryTemplate({
      feature: "notes",
      name: "get-note",
      kind: "get",
      model: "Note",
    });
    const guard = source.indexOf('await requireModuleAccess("notes")');
    expect(guard).toBeGreaterThan(-1);
    expect(source.indexOf("idSchema.safeParse(id)")).toBeGreaterThan(guard);
    expect(source.indexOf("prisma.note.findFirst(")).toBeGreaterThan(guard);
  });
});

describe("queryTemplate: never placeholders or comments", () => {
  it("writes no assembly placeholder and no comment", () => {
    for (const kind of ["list", "get"] as const) {
      const source = queryTemplate({
        feature: "notes",
        name: `${kind}-notes`,
        kind,
        model: "Note",
      });
      expect(source).not.toMatch(/Gato Project|gato-project|gato_project/);
      expect(source).not.toMatch(/^\s*\/\//m);
    }
  });
});
