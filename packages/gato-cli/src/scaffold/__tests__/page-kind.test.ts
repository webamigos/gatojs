import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { usage } from "../../cli.js";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { readState } from "../../manifest/state.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import { FIXTURE_STATE, writeProjectFile } from "./fixture-project.js";

const INDEX_PAGE = "src/app/[locale]/(app)/notes/page.tsx";
const ID_PAGE = "src/app/[locale]/(app)/notes/[id]/page.tsx";
const PAGE_GLOB = "src/app/[locale]/(app)/notes/**";
const NOTES_MESSAGES =
  '{\n  "nav": "Notes",\n  "title": "Notes",\n  "empty": "No notes yet"\n}\n';
const NOTES_MESSAGES_WITH_ID_PAGE =
  '{\n  "nav": "Notes",\n  "title": "Notes",\n  "empty": "No notes yet",\n  "page-notes-id": "Notes"\n}\n';

const GET_NOTE_QUERY = `import "server-only";

export async function getNoteQuery(id: string): Promise<NoteRow | null> {
  return null;
}
`;

const LIST_NOTES_QUERY = `import "server-only";

export async function listNotesQuery(): Promise<NoteRow[]> {
  return [];
}
`;

function notesModule(routePrefixes: string): string {
  return `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "notes",
  nav: [],
  routePrefixes: ${routePrefixes},
  commands: [],
});
`;
}

type ProjectOptions = {
  locales?: string[];
  files?: string[];
  routePrefixes?: string;
  messageLocales?: string[];
};

async function makeProject(options: ProjectOptions = {}): Promise<string> {
  const locales = options.locales ?? ["pl", "en"];
  const dir = await makeTempDir("gato-page-");
  const state = {
    ...FIXTURE_STATE,
    locales,
    defaultLocale: locales[0],
    projectModules: {
      notes: {
        manifest: {
          name: "notes",
          version: "0.1.0",
          description: "Notes",
          files: options.files ?? ["src/features/notes/**", PAGE_GLOB],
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
    notesModule(options.routePrefixes ?? '["/notes"]'),
  );
  for (const locale of options.messageLocales ?? locales) {
    await writeProjectFile(
      dir,
      `src/features/notes/i18n/${locale}.json`,
      NOTES_MESSAGES,
    );
  }
  return dir;
}

let projectDir: string;
let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(async () => {
  projectDir = await makeProject();
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function run(argv: string[], dir = projectDir) {
  return runNew({
    argv: ["page", ...argv],
    projectDir: dir,
    distribution: "bundle",
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
}

async function runJson(argv: string[], dir = projectDir) {
  const outcome = await run([...argv, "--json"], dir);
  return { outcome, report: JSON.parse(outcome.stdout) };
}

function read(path: string, dir = projectDir): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

function refusal(...problems: string[]): string {
  return `Nothing was written:\n${problems.map((p) => `- ${p}`).join("\n")}\n`;
}

function inOrder(source: string, steps: string[]): void {
  const positions = steps.map((step) => source.indexOf(step));
  for (const position of positions) {
    expect(position).toBeGreaterThanOrEqual(0);
  }
  expect([...positions].sort((a, b) => a - b)).toEqual(positions);
}

describe("gato new page: notes/[id]", () => {
  it("creates only the page and updates only the two locale files when the page glob is already in files", async () => {
    const { outcome, report } = await runJson(["notes", "notes/[id]"]);
    expect(outcome.exitCode).toBe(0);
    expect(report.created).toEqual([ID_PAGE]);
    expect([...report.updated].sort()).toEqual([
      "src/features/notes/i18n/en.json",
      "src/features/notes/i18n/pl.json",
    ]);
    expect(report.skipped).toEqual([]);
  });

  it("leaves .gato/state.json byte for byte as it was and does not run generate", async () => {
    const before = await read(".gato/state.json");
    await run(["notes", "notes/[id]"]);
    expect(await read(".gato/state.json")).toBe(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("writes a page guarded by requireModuleAccess with the params type, component name and heading key", async () => {
    await run(["notes", "notes/[id]"]);
    const page = await read(ID_PAGE);
    expect(page).toContain(
      "interface NotesByIdPageProps {\n  params: Promise<{ locale: string; id: string }>;\n}\n",
    );
    expect(page).toContain("export default async function NotesByIdPage(");
    inOrder(page, [
      "setRequestLocale(locale);",
      'await requireModuleAccess("notes");',
      'getTranslations("notes")',
      '{t("page-notes-id")}',
    ]);
    expect(page).toContain(
      'import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";',
    );
    expect(page).not.toContain("organizationId");
    expect(page).not.toMatch(/prisma/i);
    expect(page).not.toContain("//");
  });

  it("adds the heading key with the English text to every locale file after the existing keys", async () => {
    await run(["notes", "notes/[id]"]);
    expect(await read("src/features/notes/i18n/en.json")).toBe(
      NOTES_MESSAGES_WITH_ID_PAGE,
    );
    expect(await read("src/features/notes/i18n/pl.json")).toBe(
      NOTES_MESSAGES_WITH_ID_PAGE,
    );
  });

  it("lists only the non-English locale file under toTranslate", async () => {
    const { report } = await runJson(["notes", "notes/[id]"]);
    expect(report.toTranslate).toEqual([
      { path: "src/features/notes/i18n/pl.json", keys: ["page-notes-id"] },
    ]);
  });

  it("names the page test and its subject in the report", async () => {
    const { report } = await runJson(["notes", "notes/[id]"]);
    expect(report.tests).toEqual([
      {
        kind: "page",
        path: "src/app/[locale]/(app)/notes/[id]/__tests__/page.test.tsx",
        subjects: ["NotesByIdPage"],
      },
    ]);
  });

  it("with locales de, en and fr lists de and fr, never en", async () => {
    const dir = await makeProject({ locales: ["de", "en", "fr"] });
    const { report } = await runJson(["notes", "notes/[id]"], dir);
    expect(report.toTranslate).toEqual([
      { path: "src/features/notes/i18n/de.json", keys: ["page-notes-id"] },
      { path: "src/features/notes/i18n/fr.json", keys: ["page-notes-id"] },
    ]);
    for (const locale of ["de", "en", "fr"]) {
      expect(await read(`src/features/notes/i18n/${locale}.json`, dir)).toBe(
        NOTES_MESSAGES_WITH_ID_PAGE,
      );
    }
  });

  it("creates a locale file that does not exist yet with only the heading key", async () => {
    const dir = await makeProject({ messageLocales: ["en"] });
    const { report } = await runJson(["notes", "notes/[id]"], dir);
    expect(report.created).toContain("src/features/notes/i18n/pl.json");
    expect(await read("src/features/notes/i18n/pl.json", dir)).toBe(
      '{\n  "page-notes-id": "Notes"\n}\n',
    );
    expect(await read("src/features/notes/i18n/en.json", dir)).toBe(
      NOTES_MESSAGES_WITH_ID_PAGE,
    );
  });

  it("keeps a different existing text for the heading key and reports it as skipped", async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/i18n/en.json",
      '{\n  "page-notes-id": "My note"\n}\n',
    );
    const { outcome, report } = await runJson(["notes", "notes/[id]"]);
    expect(outcome.exitCode).toBe(0);
    expect(await read("src/features/notes/i18n/en.json")).toBe(
      '{\n  "page-notes-id": "My note"\n}\n',
    );
    expect(report.skipped).toEqual([
      {
        path: "src/features/notes/i18n/en.json",
        reason: 'key page-notes-id has different text: kept "My note"',
      },
    ]);
  });

  it("does not list a locale file that already holds the heading key with the same text", async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/i18n/pl.json",
      NOTES_MESSAGES_WITH_ID_PAGE,
    );
    const { report } = await runJson(["notes", "notes/[id]"]);
    expect(report.updated).toEqual(["src/features/notes/i18n/en.json"]);
    expect(report.skipped).toEqual([]);
  });

  it("names only npm run verify as the next step", async () => {
    const { report } = await runJson(["notes", "notes/[id]"]);
    expect(report.nextSteps).toEqual(["npm run verify"]);
  });

  it("with --dry-run reports the plan and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const { outcome, report } = await runJson([
      "notes",
      "notes/[id]",
      "--dry-run",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(report.dryRun).toBe(true);
    expect(report.created).toEqual([ID_PAGE]);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(existsSync(join(projectDir, ID_PAGE))).toBe(false);
  });

  it("prints the created and updated paths without --json", async () => {
    const outcome = await run(["notes", "notes/[id]"]);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toContain(`created ${ID_PAGE}\n`);
    expect(outcome.stdout).toContain(
      "updated src/features/notes/i18n/en.json\n",
    );
  });

  it("writes no assembly placeholder and nothing under a tests folder", async () => {
    const { report } = await runJson(["notes", "notes/[id]"]);
    expect(report.created).toEqual([ID_PAGE]);
    for (const path of [...report.created, ...report.updated]) {
      expect(path).not.toContain("__tests__");
      expect(await read(path)).not.toMatch(
        /Gato Project|gato-project|gato_project/,
      );
    }
  });
});

describe("gato new page: other paths of the feature", () => {
  it("uses page-<segments> as the heading key and <Segments>Page as the component", async () => {
    const { report } = await runJson(["notes", "notes/archive"]);
    expect(report.created).toEqual([
      "src/app/[locale]/(app)/notes/archive/page.tsx",
    ]);
    const page = await read("src/app/[locale]/(app)/notes/archive/page.tsx");
    expect(page).toContain("export default async function NotesArchivePage(");
    expect(page).toContain('{t("page-notes-archive")}');
    expect(page).toContain('await requireModuleAccess("notes");');
    const messages = JSON.parse(await read("src/features/notes/i18n/en.json"));
    expect(typeof messages["page-notes-archive"]).toBe("string");
    expect(report.tests[0].subjects).toEqual(["NotesArchivePage"]);
  });

  it("joins a static segment after a param into the component name and the key", async () => {
    const { report } = await runJson(["notes", "notes/[id]/edit"]);
    expect(report.created).toEqual([
      "src/app/[locale]/(app)/notes/[id]/edit/page.tsx",
    ]);
    const page = await read("src/app/[locale]/(app)/notes/[id]/edit/page.tsx");
    expect(page).toContain("export default async function NotesByIdEditPage(");
    expect(page).toContain('{t("page-notes-id-edit")}');
    expect(report.tests[0].subjects).toEqual(["NotesByIdEditPage"]);
  });

  it("accepts a prefix match at a segment boundary of any depth", async () => {
    const outcome = await run(["notes", "notes/a/b"]);
    expect(outcome.exitCode).toBe(0);
    expect(
      existsSync(join(projectDir, "src/app/[locale]/(app)/notes/a/b/page.tsx")),
    ).toBe(true);
  });
});

describe("gato new page: route prefixes", () => {
  it("refuses a path outside the routes of the feature", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["notes", "billing/x"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        'Page path "billing/x" is outside the routes of feature notes (/notes)',
      ),
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("lists every route prefix of the feature in the refusal", async () => {
    const dir = await makeProject({ routePrefixes: '["/notes", "/memos"]' });
    const outcome = await run(["notes", "billing/x"], dir);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        'Page path "billing/x" is outside the routes of feature notes (/notes, /memos)',
      ),
    );
  });

  it("refuses a path that only starts with the prefix text, not at a segment boundary", async () => {
    const outcome = await run(["notes", "notes-extra"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        'Page path "notes-extra" is outside the routes of feature notes (/notes)',
      ),
    );
    expect(
      existsSync(join(projectDir, "src/app/[locale]/(app)/notes-extra")),
    ).toBe(false);
  });

  it("refuses notes-extra/[id] the same way", async () => {
    const outcome = await run(["notes", "notes-extra/[id]"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        'Page path "notes-extra/[id]" is outside the routes of feature notes (/notes)',
      ),
    );
  });

  it("creates a page under a second prefix and adds its glob to files", async () => {
    const dir = await makeProject({ routePrefixes: '["/notes", "/memos"]' });
    const { outcome, report } = await runJson(["notes", "memos"], dir);
    expect(outcome.exitCode).toBe(0);
    expect(report.created).toEqual(["src/app/[locale]/(app)/memos/page.tsx"]);
    expect(report.updated).toContain(".gato/state.json");
    const state = await readState(dir);
    expect(state.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
      PAGE_GLOB,
      "src/app/[locale]/(app)/memos/**",
    ]);
    const page = await read("src/app/[locale]/(app)/memos/page.tsx", dir);
    expect(page).toContain("export default async function MemosPage(");
    expect(page).toContain('{t("page-memos")}');
    expect(report.tests).toEqual([
      {
        kind: "page",
        path: "src/app/[locale]/(app)/memos/__tests__/page.test.tsx",
        subjects: ["MemosPage"],
      },
    ]);
  });

  it("runs generate once when the state changed", async () => {
    const dir = await makeProject({ routePrefixes: '["/notes", "/memos"]' });
    await run(["notes", "memos"], dir);
    expect(runGenerate).toHaveBeenCalledTimes(1);
    expect(runGenerate).toHaveBeenCalledWith(dir);
  });

  it("adds the first-segment glob when the feature has none yet, for a nested path", async () => {
    const dir = await makeProject({ files: ["src/features/notes/**"] });
    const { report } = await runJson(["notes", "notes/[id]"], dir);
    expect(report.updated).toContain(".gato/state.json");
    const state = await readState(dir);
    expect(state.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
      PAGE_GLOB,
    ]);
    expect(runGenerate).toHaveBeenCalledTimes(1);
  });

  it("does not add the glob a second time for another page under the same prefix", async () => {
    const dir = await makeProject({ files: ["src/features/notes/**"] });
    await run(["notes", "notes/[id]"], dir);
    const second = await runJson(["notes", "notes/archive"], dir);
    expect(second.outcome.exitCode).toBe(0);
    expect(second.report.updated).not.toContain(".gato/state.json");
    const state = await readState(dir);
    expect(state.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
      PAGE_GLOB,
    ]);
  });

  it("refuses when routePrefixes is not a plain array of strings", async () => {
    const dir = await makeProject({ routePrefixes: "ROUTES" });
    const before = await snapshotDir(dir, []);
    const outcome = await run(["notes", "notes/[id]"], dir);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        "Cannot read routePrefixes in src/features/notes/module.ts; keep it a plain array of strings",
      ),
    );
    expect(await snapshotDir(dir, [])).toEqual(before);
  });
});

describe("gato new page: refusals", () => {
  it.each([
    "notes/../admin",
    "./notes",
    "/notes",
    "notes//x",
    "notes/[...slug]",
    "Notes",
  ])("refuses the path %j and writes nothing", async (path) => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["notes", path]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        `Page path "${path}": use segments of lowercase letters, digits and hyphens, or [param]`,
      ),
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("refuses a feature that is not a project feature", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["billing", "billing"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        "Feature billing is not a project feature; run: npm run gato -- new feature billing",
      ),
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses an invalid feature name", async () => {
    const outcome = await run(["../notes", "notes"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        'Feature name "../notes": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters',
      ),
    );
  });

  it("refuses to overwrite an existing page and changes no file", async () => {
    await writeProjectFile(projectDir, INDEX_PAGE, "export default 1;\n");
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["notes", "notes"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(refusal(`File exists: ${INDEX_PAGE}`));
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("refuses the same page the second time", async () => {
    await run(["notes", "notes/[id]"]);
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["notes", "notes/[id]"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(refusal(`File exists: ${ID_PAGE}`));
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses a feature whose module.ts is missing and writes nothing", async () => {
    await rm(join(projectDir, "src/features/notes/module.ts"));
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["notes", "notes/[id]"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal("Module file not found: src/features/notes/module.ts"),
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("refuses a missing path with the missing-argument error", async () => {
    const outcome = await run(["notes"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("Specify the path\n");
  });

  it("does not know --permission", async () => {
    const outcome = await run([
      "notes",
      "notes/[id]",
      "--permission",
      "notes.read",
    ]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("Unknown option: --permission\n");
    expect(existsSync(join(projectDir, ID_PAGE))).toBe(false);
  });
});

describe("gato new page: --query get", () => {
  beforeEach(async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/services/queries/get-note-query.ts",
      GET_NOTE_QUERY,
    );
  });

  it("imports the query, calls it with the id after the module check, and answers notFound for null", async () => {
    const outcome = await run(["notes", "notes/[id]", "--query", "get-note"]);
    expect(outcome.exitCode).toBe(0);
    const page = await read(ID_PAGE);
    expect(page).toContain(
      'import { getNoteQuery } from "@/features/notes/services/queries/get-note-query";',
    );
    expect(page).toContain('import { notFound } from "next/navigation";');
    expect(page).toMatch(/const \{[^}]*\bid\b[^}]*\} = await params;/);
    expect(page).toMatch(/const note = await getNoteQuery\(id\);/);
    expect(page).toMatch(/if \(note === null\) \{\s*notFound\(\);\s*\}/);
    expect(page).toContain("{note.id}");
    expect(page).toContain('{t("page-notes-id")}');
    expect(page).not.toContain("<ul");
    expect(page).not.toContain("<li");
    expect(page).not.toContain("rows");
    inOrder(page, [
      "setRequestLocale(locale);",
      'await requireModuleAccess("notes");',
      "await getNoteQuery(id)",
      "notFound();",
      "{note.id}",
    ]);
  });

  it("names the item after the whole query noun for a get query", async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/services/queries/get-status-query.ts",
      "export async function getStatusQuery(id: string) {\n  return null;\n}\n",
    );
    const outcome = await run(["notes", "notes/[id]", "--query", "get-status"]);
    expect(outcome.exitCode).toBe(0);
    const page = await read(ID_PAGE);
    expect(page).toContain("const status = await getStatusQuery(id)");
    expect(page).toContain("{status.id}");
  });

  it("still names the page NotesByIdPage and the same test subject", async () => {
    const { report } = await runJson([
      "notes",
      "notes/[id]",
      "--query",
      "get-note",
    ]);
    expect(report.created).toEqual([ID_PAGE]);
    expect(report.tests[0].subjects).toEqual(["NotesByIdPage"]);
  });

  it("refuses a page path without a param", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run([
      "notes",
      "notes/archive",
      "--query",
      "get-note",
    ]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        "Query get-note takes an id; use a page path that ends with a [param] segment",
      ),
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses a path whose param is not the last segment", async () => {
    const outcome = await run([
      "notes",
      "notes/[id]/edit",
      "--query",
      "get-note",
    ]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        "Query get-note takes an id; use a page path that ends with a [param] segment",
      ),
    );
  });
});

describe("gato new page: --query list", () => {
  beforeEach(async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/services/queries/list-notes-query.ts",
      LIST_NOTES_QUERY,
    );
  });

  it("calls the list query after the module check and renders the empty text or one li per row", async () => {
    const outcome = await run([
      "notes",
      "notes/archive",
      "--query",
      "list-notes",
    ]);
    expect(outcome.exitCode).toBe(0);
    const page = await read("src/app/[locale]/(app)/notes/archive/page.tsx");
    expect(page).toContain(
      'import { listNotesQuery } from "@/features/notes/services/queries/list-notes-query";',
    );
    expect(page).toContain('t("empty")');
    expect(page).toContain("<ul");
    expect(page).toContain("<li key={note.id}>{note.id}</li>");
    expect(page).not.toContain("notFound");
    inOrder(page, [
      'await requireModuleAccess("notes");',
      "await listNotesQuery()",
      't("empty")',
      "<ul",
    ]);
  });

  it("names the row after the query noun, not after its first word", async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/services/queries/list-user-notes-query.ts",
      "export async function listUserNotesQuery(): Promise<Row[]> {\n  return [];\n}\n",
    );
    const outcome = await run([
      "notes",
      "notes/archive",
      "--query",
      "list-user-notes",
    ]);
    expect(outcome.exitCode).toBe(0);
    const page = await read("src/app/[locale]/(app)/notes/archive/page.tsx");
    expect(page).toContain("<li key={userNote.id}>{userNote.id}</li>");
  });

  it("accepts a list query on a path with a param", async () => {
    const outcome = await run([
      "notes",
      "notes/[id]/tags",
      "--query",
      "list-notes",
    ]);
    expect(outcome.exitCode).toBe(0);
  });
});

describe("gato new page: --query refusals", () => {
  it("refuses a query file that does not exist", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["notes", "notes/[id]", "--query", "missing"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        "Query missing not found: src/features/notes/services/queries/missing-query.ts",
      ),
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses a query whose export has another signature", async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/services/queries/list-notes-query.ts",
      "export async function listNotesQuery(page: number) {}\n",
    );
    const outcome = await run([
      "notes",
      "notes/archive",
      "--query",
      "list-notes",
    ]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        "Cannot read the signature of listNotesQuery in src/features/notes/services/queries/list-notes-query.ts",
      ),
    );
    expect(
      existsSync(join(projectDir, "src/app/[locale]/(app)/notes/archive")),
    ).toBe(false);
  });

  it("refuses a query file that does not export the expected name", async () => {
    await writeProjectFile(
      projectDir,
      "src/features/notes/services/queries/list-notes-query.ts",
      "export async function somethingElse() {}\n",
    );
    const outcome = await run([
      "notes",
      "notes/archive",
      "--query",
      "list-notes",
    ]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      refusal(
        "Cannot read the signature of listNotesQuery in src/features/notes/services/queries/list-notes-query.ts",
      ),
    );
  });

  it.each(["../secrets", "Get-Note", "get/note"])(
    "refuses the query name %j before reading any file",
    async (name) => {
      const outcome = await run(["notes", "notes/[id]", "--query", name]);
      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe(
        refusal(
          `Query name "${name}": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters`,
        ),
      );
    },
  );
});

describe("usage of new page", () => {
  it("the bundle distribution lists the page kind with its option", () => {
    expect(usage("bundle")).toContain(
      "npm run gato -- new page <feature> <path> [--query <name>]",
    );
  });

  it("the npm distribution lists the page kind with gato", () => {
    expect(usage("npm")).toContain(
      "gato new page <feature> <path> [--query <name>]",
    );
  });

  it("registers page next to feature", () => {
    expect(SCAFFOLD_KINDS.map((kind) => kind.name).slice(0, 3)).toEqual([
      "feature",
      "model",
      "page",
    ]);
  });
});
