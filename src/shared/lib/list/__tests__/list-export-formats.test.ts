import { describe, expect, it } from "vitest";
import {
  defineListExport,
  defineListSource,
  ListExportError,
  type ExportFormat,
} from "@/shared/lib/list/list-export";

interface Person {
  name: string;
}

const people = defineListSource<Person>({
  module: "organizations",
  groups: () => [
    { count: () => Promise.resolve(0), find: () => Promise.resolve([]) },
  ],
});

function exportWith(formats?: readonly ExportFormat[]) {
  return defineListExport<Person>({
    key: "organizations.people",
    source: people,
    permission: "organizations.view-members",
    columns: [{ key: "name", type: "text", value: ({ name }) => name }],
    ...(formats === undefined ? {} : { formats }),
  });
}

function refusal(formats: readonly ExportFormat[]): unknown {
  try {
    return exportWith(formats);
  } catch (error) {
    return error;
  }
}

describe("the formats of an export", () => {
  it("are Excel and then CSV when the definition does not name them", () => {
    expect(exportWith().formats).toEqual(["xlsx", "csv"]);
  });

  it("are Excel and then CSV when the definition has undefined", () => {
    expect(
      defineListExport<Person>({ ...exportWith(), formats: undefined }).formats,
    ).toEqual(["xlsx", "csv"]);
  });

  it.each<[readonly ExportFormat[]]>([
    [["csv"]],
    [["xlsx"]],
    [["csv", "xlsx"]],
    [["xlsx", "csv"]],
  ])("stay as the definition names them: %j", (formats) => {
    expect(exportWith(formats).formats).toEqual(formats);
  });

  it.each<[string, readonly ExportFormat[]]>([
    ["an empty list", []],
    ["CSV twice", ["csv", "csv"]],
    ["Excel twice around CSV", ["xlsx", "csv", "xlsx"]],
  ])("refuse %s and name the export", (_label, formats) => {
    const error = refusal(formats);

    expect(error).toBeInstanceOf(ListExportError);
    expect((error as Error).message).toContain("organizations.people");
    expect((error as Error).message).toContain(
      "needs one or more different formats",
    );
  });
});
