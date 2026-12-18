import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { removeTempDirs } from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import { makeDataProject } from "./data-project.js";
import { writeProjectFile } from "./fixture-project.js";

const ID_PAGE = "src/app/[locale]/(app)/notes/[id]/page.tsx";
const LIST_PAGE = "src/app/[locale]/(app)/notes/archive/page.tsx";

let projectDir: string;
let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(async () => {
  projectDir = await makeDataProject();
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function pageFor(
  query: string,
  exportName: string,
  signature: string,
  pagePath: string,
): Promise<string> {
  await writeProjectFile(
    projectDir,
    `src/features/notes/services/queries/${query}-query.ts`,
    `export async function ${exportName}${signature} {\n  return null;\n}\n`,
  );
  const outcome = await runNew({
    argv: ["page", "notes", pagePath, "--query", query],
    projectDir,
    distribution: "bundle",
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
  expect(outcome.stderr).toBe("");
  expect(outcome.exitCode).toBe(0);
  return readFile(
    join(projectDir, pagePath === "notes/[id]" ? ID_PAGE : LIST_PAGE),
    "utf8",
  );
}

describe("gato new page --query get: a reserved or unsafe item name", () => {
  it.each([
    ["get-2fa", "get2faQuery"],
    ["get-locale", "getLocaleQuery"],
    ["get-params", "getParamsQuery"],
    ["get-t", "getTQuery"],
    ["get-new", "getNewQuery"],
  ])("names the item item for %s", async (query, exportName) => {
    const page = await pageFor(
      query,
      exportName,
      "(id: string): Promise<Row | null>",
      "notes/[id]",
    );
    expect(page).toMatch(
      new RegExp(`const item = await ${exportName}\\(id\\);`),
    );
    expect(page).toContain("if (item === null) {");
    expect(page).toContain("{item.id}");
  });
});

describe("gato new page --query list: a reserved or unsafe row name", () => {
  it.each([
    ["list-news", "listNewsQuery"],
    ["list-locales", "listLocalesQuery"],
    ["list-2fas", "list2fasQuery"],
  ])("names the row row for %s", async (query, exportName) => {
    const page = await pageFor(
      query,
      exportName,
      "(): Promise<Row[]>",
      "notes/archive",
    );
    expect(page).toContain("<li key={row.id}>{row.id}</li>");
    expect(page).not.toMatch(/\{new\.id\}|\{locale\.id\}|\{2fa\.id\}/);
  });
});

describe("gato new page --query get: an item name equal to a route param", () => {
  it("falls back to item so the param is not declared twice", async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/services/queries/get-note-query.ts",
      "export async function getNoteQuery(id: string): Promise<Row | null> {\n  return null;\n}\n",
    );
    const outcome = await runNew({
      argv: ["page", "notes", "notes/[note]", "--query", "get-note"],
      projectDir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(outcome.stderr).toBe("");
    expect(outcome.exitCode).toBe(0);
    const page = await readFile(
      join(projectDir, "src/app/[locale]/(app)/notes/[note]/page.tsx"),
      "utf8",
    );
    expect(page).toContain("const item = await getNoteQuery(note);");
    expect(page).toContain("if (item === null) {");
    expect(page).toContain("{item.id}");
    expect(page.match(/\bconst note\b/g)).toBeNull();
  });
});

describe("gato new page --query: a safe derived name stays", () => {
  it("keeps note for get-note", async () => {
    const page = await pageFor(
      "get-note",
      "getNoteQuery",
      "(id: string): Promise<Row | null>",
      "notes/[id]",
    );
    expect(page).toContain("const note = await getNoteQuery(id);");
  });
});
