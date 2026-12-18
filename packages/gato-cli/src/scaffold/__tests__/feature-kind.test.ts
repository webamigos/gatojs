import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { usage, type CliDistribution } from "../../cli.js";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { readState } from "../../manifest/state.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import {
  FIXTURE_STATE,
  makeFixtureProject,
  writeProjectFile,
} from "./fixture-project.js";

const BILLING_MODULE_SOURCE = 'export default { key: "billing" };\n';

const NOTES_MODULE_TS = `import { defineModule } from "@/shared/lib/modules/define-module";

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

const NOTES_MESSAGES =
  '{\n  "nav": "Notes",\n  "title": "Notes",\n  "empty": "No notes yet"\n}\n';

const NOTES_PAGE = "src/app/[locale]/(app)/notes/page.tsx";

const EXPECTED_STATE_AFTER_NEW_NOTES = `{
  "gatoVersion": "0.119.0",
  "gatoRepo": "https://github.com/webamigos/gatojs.git",
  "gatoFormat": 21,
  "project": {
    "name": "Notes App",
    "slug": "notes-app"
  },
  "locales": [
    "pl",
    "en"
  ],
  "defaultLocale": "pl",
  "modules": {
    "api-keys": {
      "version": "0.3.0",
      "manifest": {
        "name": "api-keys",
        "version": "0.3.0",
        "description": "API keys",
        "requires": [],
        "files": [
          "src/features/api-keys/**"
        ],
        "dependencies": {},
        "devDependencies": {},
        "env": [],
        "schemaRelations": [],
        "compose": null,
        "selfhostCompose": null,
        "ciSteps": null,
        "workspaces": [],
        "scripts": {},
        "verify": null
      },
      "files": {
        "src/features/api-keys/module.ts": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
      }
    },
    "core": {
      "version": "0.74.0",
      "manifest": {
        "name": "core",
        "version": "0.74.0",
        "description": "Core",
        "requires": [],
        "files": [
          "src/features/dashboard/**",
          "src/app/**"
        ],
        "dependencies": {},
        "devDependencies": {},
        "env": [],
        "schemaRelations": [],
        "compose": null,
        "selfhostCompose": null,
        "ciSteps": null,
        "workspaces": [],
        "scripts": {},
        "verify": null
      },
      "files": {
        "src/features/dashboard/module.ts": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      }
    }
  },
  "projectModules": {
    "billing": {
      "manifest": {
        "name": "billing",
        "version": "0.1.0",
        "description": "Billing",
        "requires": [],
        "files": [
          "src/features/billing/**"
        ],
        "dependencies": {},
        "devDependencies": {},
        "env": [],
        "schemaRelations": [],
        "compose": null,
        "selfhostCompose": null,
        "ciSteps": null,
        "workspaces": [],
        "scripts": {},
        "verify": null
      }
    },
    "notes": {
      "manifest": {
        "name": "notes",
        "version": "0.1.0",
        "description": "Notes",
        "requires": [],
        "files": [
          "src/features/notes/**",
          "src/app/[locale]/(app)/notes/**"
        ],
        "dependencies": {},
        "devDependencies": {},
        "env": [],
        "schemaRelations": [],
        "compose": null,
        "selfhostCompose": null,
        "ciSteps": null,
        "workspaces": [],
        "scripts": {},
        "verify": null
      }
    }
  },
  "ejected": {}
}
`;

let projectDir: string;
let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

async function makeFeatureProject(
  locales: string[] = ["pl", "en"],
  defaultLocale = "pl",
): Promise<string> {
  const dir = await makeTempDir("gato-feature-");
  const state = {
    ...FIXTURE_STATE,
    locales,
    defaultLocale,
    projectModules: {
      billing: {
        manifest: {
          name: "billing",
          version: "0.1.0",
          description: "Billing",
          files: ["src/features/billing/**"],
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
    "src/features/billing/module.ts",
    BILLING_MODULE_SOURCE,
  );
  return dir;
}

beforeEach(async () => {
  projectDir = await makeFeatureProject();
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function run(
  argv: string[],
  options: { dir?: string; distribution?: CliDistribution } = {},
) {
  return runNew({
    argv,
    projectDir: options.dir ?? projectDir,
    distribution: options.distribution ?? "bundle",
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
}

async function runJson(argv: string[], dir?: string) {
  const outcome = await run([...argv, "--json"], { dir });
  return { outcome, report: JSON.parse(outcome.stdout) };
}

function read(path: string, dir = projectDir): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function filesUnder(dir: string, relative: string): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(join(dir, relative), { withFileTypes: true });
  for (const entry of entries) {
    const path = `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      found.push(...(await filesUnder(dir, path)));
    } else {
      found.push(path);
    }
  }
  return found;
}

describe("gato new feature: what it writes", () => {
  it("creates exactly the module, both locale files, the catalogue and the page, and updates the state", async () => {
    const { outcome, report } = await runJson(["feature", "notes"]);
    expect(outcome.exitCode).toBe(0);
    expect(report.ok).toBe(true);
    expect(report.dryRun).toBe(false);
    expect([...report.created].sort()).toEqual([
      "src/app/[locale]/(app)/notes/page.tsx",
      "src/features/notes/extension-points.json",
      "src/features/notes/i18n/en.json",
      "src/features/notes/i18n/pl.json",
      "src/features/notes/module.ts",
    ]);
    expect(report.updated).toEqual([".gato/state.json"]);
    expect((await filesUnder(projectDir, "src/features/notes")).sort()).toEqual(
      [
        "src/features/notes/extension-points.json",
        "src/features/notes/i18n/en.json",
        "src/features/notes/i18n/pl.json",
        "src/features/notes/module.ts",
      ],
    );
    expect(existsSync(join(projectDir, NOTES_PAGE))).toBe(true);
  });

  it("writes module.ts with the key, one nav item, the route prefix and an empty commands array", async () => {
    await run(["feature", "notes"]);
    expect(await read("src/features/notes/module.ts")).toBe(NOTES_MODULE_TS);
  });

  it("gives every project locale the English nav, title and empty texts", async () => {
    await run(["feature", "notes"]);
    expect(await read("src/features/notes/i18n/en.json")).toBe(NOTES_MESSAGES);
    expect(await read("src/features/notes/i18n/pl.json")).toBe(NOTES_MESSAGES);
  });

  it("lists only the non-English locale files under toTranslate", async () => {
    const { report } = await runJson(["feature", "notes"]);
    expect(report.toTranslate).toEqual([
      {
        path: "src/features/notes/i18n/pl.json",
        keys: ["nav", "title", "empty"],
      },
    ]);
  });

  it("with locales de, en and fr writes three files and lists de and fr, never en, under toTranslate", async () => {
    const dir = await makeFeatureProject(["de", "en", "fr"], "en");
    const { outcome, report } = await runJson(["feature", "notes"], dir);
    expect(outcome.exitCode).toBe(0);
    expect(report.toTranslate).toEqual([
      {
        path: "src/features/notes/i18n/de.json",
        keys: ["nav", "title", "empty"],
      },
      {
        path: "src/features/notes/i18n/fr.json",
        keys: ["nav", "title", "empty"],
      },
    ]);
    expect(await read("src/features/notes/i18n/de.json", dir)).toBe(
      NOTES_MESSAGES,
    );
    expect(await read("src/features/notes/i18n/en.json", dir)).toBe(
      NOTES_MESSAGES,
    );
    expect(await read("src/features/notes/i18n/fr.json", dir)).toBe(
      NOTES_MESSAGES,
    );
    expect(existsSync(join(dir, "src/features/notes/i18n/pl.json"))).toBe(
      false,
    );
  });

  it("writes an experimental catalogue entry for the module and its nav item", async () => {
    await run(["feature", "notes"]);
    const catalogue = await read("src/features/notes/extension-points.json");
    expect(JSON.parse(catalogue)).toEqual({
      stability: "experimental",
      description: "Notes",
      nav: {
        "notes.home": {
          stability: "experimental",
          description: "Notes link in the sidebar",
        },
      },
    });
    expect(catalogue).toBe(
      '{\n  "stability": "experimental",\n  "description": "Notes",\n  "nav": {\n    "notes.home": {\n      "stability": "experimental",\n      "description": "Notes link in the sidebar"\n    }\n  }\n}\n',
    );
  });

  it("registers projectModules.notes with version 0.1.0, the display name, no requires and the feature and page globs", async () => {
    await run(["feature", "notes"]);
    const state = await readState(projectDir);
    const manifest = state.projectModules.notes?.manifest;
    expect(manifest?.name).toBe("notes");
    expect(manifest?.version).toBe("0.1.0");
    expect(manifest?.description).toBe("Notes");
    expect(manifest?.requires).toEqual([]);
    expect(manifest?.files).toEqual([
      "src/features/notes/**",
      "src/app/[locale]/(app)/notes/**",
    ]);
    expect(manifest?.schemaRelations).toEqual([]);
    expect(state.projectModules.billing?.manifest.files).toEqual([
      "src/features/billing/**",
    ]);
  });

  it("rewrites .gato/state.json canonically, the way state sync writes it", async () => {
    await run(["feature", "notes"]);
    expect(await read(".gato/state.json")).toBe(EXPECTED_STATE_AFTER_NEW_NOTES);
  });

  it("writes a page that sets the locale, checks module access, then renders the title and empty texts", async () => {
    await run(["feature", "notes"]);
    const page = await read(NOTES_PAGE);
    const steps = [
      "setRequestLocale(locale);",
      'await requireModuleAccess("notes");',
      'getTranslations("notes")',
      '{t("title")}',
      '{t("empty")}',
    ];
    const positions = steps.map((step) => page.indexOf(step));
    for (const position of positions) {
      expect(position).toBeGreaterThanOrEqual(0);
    }
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(page).toContain("export default async function NotesPage");
    expect(page).toContain(
      'import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";',
    );
    expect(page).not.toContain("organizationId");
    expect(page).not.toMatch(/prisma/i);
  });

  it("names the page test and the next steps in the report", async () => {
    const { report } = await runJson(["feature", "notes"]);
    expect(report.tests).toEqual([
      {
        kind: "page",
        path: "src/app/[locale]/(app)/notes/__tests__/page.test.tsx",
        subjects: ["NotesPage"],
      },
    ]);
    expect(report.nextSteps).toEqual([
      "npm run gato -- new model notes <Name>",
      "npm run verify",
    ]);
    expect(report.skipped).toEqual([]);
  });

  it("runs gato generate once after writing, because it changed the state and module.ts", async () => {
    await run(["feature", "notes"]);
    expect(runGenerate).toHaveBeenCalledTimes(1);
    expect(runGenerate).toHaveBeenCalledWith(projectDir);
  });

  it("prints created and updated paths on stdout without --json", async () => {
    const outcome = await run(["feature", "notes"]);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toContain("created src/features/notes/module.ts\n");
    expect(outcome.stdout).toContain(`created ${NOTES_PAGE}\n`);
    expect(outcome.stdout).toContain("updated .gato/state.json\n");
  });

  it("with --dry-run reports the same plan and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const { outcome, report } = await runJson([
      "feature",
      "notes",
      "--dry-run",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(report.dryRun).toBe(true);
    expect(report.created).toContain("src/features/notes/module.ts");
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });
});

describe("gato new feature: --icon", () => {
  it("writes the given lucide name into the nav item", async () => {
    const outcome = await run(["feature", "notes", "--icon", "notebook-pen"]);
    expect(outcome.exitCode).toBe(0);
    const moduleSource = await read("src/features/notes/module.ts");
    expect(moduleSource).toContain('      icon: "notebook-pen",\n');
    expect(moduleSource).not.toContain('icon: "box"');
  });

  it("refuses an icon that is not a lucide name and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["feature", "notes", "--icon", "Box!"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Icon "Box!": use a lucide icon name such as box or notebook-pen\n',
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it.each(["notebook-", "note--book", "Box", "box pen", "../box"])(
    "refuses the icon %j",
    async (icon) => {
      const outcome = await run(["feature", "notes", "--icon", icon]);
      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe(
        `Nothing was written:\n- Icon "${icon}": use a lucide icon name such as box or notebook-pen\n`,
      );
    },
  );

  it("accepts an icon with digits", async () => {
    const outcome = await run(["feature", "notes", "--icon", "clock-3"]);
    expect(outcome.exitCode).toBe(0);
    expect(await read("src/features/notes/module.ts")).toContain(
      'icon: "clock-3",',
    );
  });
});

describe("gato new feature: --no-page", () => {
  it("writes no page, no nav item, no nav catalogue entry and only the feature glob", async () => {
    const { outcome, report } = await runJson([
      "feature",
      "notes",
      "--no-page",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect([...report.created].sort()).toEqual([
      "src/features/notes/extension-points.json",
      "src/features/notes/i18n/en.json",
      "src/features/notes/i18n/pl.json",
      "src/features/notes/module.ts",
    ]);
    expect(existsSync(join(projectDir, NOTES_PAGE))).toBe(false);
    const moduleSource = await read("src/features/notes/module.ts");
    expect(moduleSource).toContain("  nav: [],\n");
    expect(moduleSource).not.toContain("notes.home");
    expect(moduleSource).toContain('  key: "notes",\n');
    expect(moduleSource).toContain("  commands: [],\n");
    expect(
      JSON.parse(await read("src/features/notes/extension-points.json")),
    ).toEqual({ stability: "experimental", description: "Notes" });
    const state = await readState(projectDir);
    expect(state.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
    ]);
  });

  it("writes only the title and empty texts and lists only those keys to translate", async () => {
    const { report } = await runJson(["feature", "notes", "--no-page"]);
    const expected = '{\n  "title": "Notes",\n  "empty": "No notes yet"\n}\n';
    expect(await read("src/features/notes/i18n/en.json")).toBe(expected);
    expect(await read("src/features/notes/i18n/pl.json")).toBe(expected);
    expect(report.toTranslate).toEqual([
      { path: "src/features/notes/i18n/pl.json", keys: ["title", "empty"] },
    ]);
  });

  it("names no page test", async () => {
    const { report } = await runJson(["feature", "notes", "--no-page"]);
    expect(report.tests).toEqual([]);
  });
});

describe("gato new feature: a hyphenated name", () => {
  it("uses the name as the key, nav id, href and route, and the display name in the texts", async () => {
    const outcome = await run(["feature", "time-off"]);
    expect(outcome.exitCode).toBe(0);
    const moduleSource = await read("src/features/time-off/module.ts");
    expect(moduleSource).toContain('  key: "time-off",\n');
    expect(moduleSource).toContain('      id: "time-off.home",\n');
    expect(moduleSource).toContain('      href: "/time-off",\n');
    expect(moduleSource).toContain('  routePrefixes: ["/time-off"],\n');
    expect(await read("src/features/time-off/i18n/en.json")).toBe(
      '{\n  "nav": "Time off",\n  "title": "Time off",\n  "empty": "No time off yet"\n}\n',
    );
    const page = await read("src/app/[locale]/(app)/time-off/page.tsx");
    expect(page).toContain("export default async function TimeOffPage");
    expect(page).toContain('await requireModuleAccess("time-off");');
    expect(page).toContain('getTranslations("time-off")');
    const state = await readState(projectDir);
    expect(state.projectModules["time-off"]?.manifest.files).toEqual([
      "src/features/time-off/**",
      "src/app/[locale]/(app)/time-off/**",
    ]);
    expect(state.projectModules["time-off"]?.manifest.description).toBe(
      "Time off",
    );
  });

  it("describes the nav item with the display name in the catalogue and names the page test subject", async () => {
    const { report } = await runJson(["feature", "time-off"]);
    expect(
      JSON.parse(await read("src/features/time-off/extension-points.json")),
    ).toEqual({
      stability: "experimental",
      description: "Time off",
      nav: {
        "time-off.home": {
          stability: "experimental",
          description: "Time off link in the sidebar",
        },
      },
    });
    expect(report.tests).toEqual([
      {
        kind: "page",
        path: "src/app/[locale]/(app)/time-off/__tests__/page.test.tsx",
        subjects: ["TimeOffPage"],
      },
    ]);
    expect(report.nextSteps).toEqual([
      "npm run gato -- new model time-off <Name>",
      "npm run verify",
    ]);
  });
});

describe("gato new feature: refusals", () => {
  it("refuses a feature that already exists in projectModules and writes nothing", async () => {
    const dir = await makeFixtureProject();
    const before = await snapshotDir(dir, []);
    const outcome = await run(["feature", "notes"], { dir });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      "Nothing was written:\n- Feature notes already exists in projectModules\n",
    );
    expect(await snapshotDir(dir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("refuses the name of a core feature", async () => {
    const outcome = await run(["feature", "dashboard"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Feature name "dashboard" belongs to the GatoJS module core\n',
    );
    expect(existsSync(join(projectDir, "src/features/dashboard"))).toBe(false);
  });

  it("refuses the key of an installed GatoJS module", async () => {
    const outcome = await run(["feature", "api-keys"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Feature name "api-keys" belongs to the GatoJS module api-keys\n',
    );
  });

  it("refuses the reserved name app", async () => {
    const outcome = await run(["feature", "app"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Feature name "app" is reserved\n',
    );
  });

  it.each(["Notes", "n", "notes-", "no--tes", "9lives"])(
    "refuses the malformed name %j",
    async (name) => {
      const before = await snapshotDir(projectDir, []);
      const outcome = await run(["feature", name]);
      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe(
        `Nothing was written:\n- Feature name "${name}": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters\n`,
      );
      expect(await snapshotDir(projectDir, [])).toEqual(before);
    },
  );

  it("refuses when the feature folder exists without a projectModules entry and leaves it untouched", async () => {
    await writeProjectFile(projectDir, "src/features/notes/notes.md", "mine\n");
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["feature", "notes"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      "Nothing was written:\n- Folder src/features/notes already exists\n",
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses a run without the feature name", async () => {
    const outcome = await run(["feature"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("Specify the feature\n");
  });

  it("refuses an extra positional and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["feature", "notes", "extra"]);
    expect(outcome.exitCode).toBe(1);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses an unknown option", async () => {
    const outcome = await run(["feature", "notes", "--force"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("Unknown option: --force\n");
  });

  it("returns a refusal as JSON with --json", async () => {
    const dir = await makeFixtureProject();
    const { outcome, report } = await runJson(["feature", "notes"], dir);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    expect(report).toEqual({
      ok: false,
      problems: ["Feature notes already exists in projectModules"],
    });
  });
});

describe("gato new feature: placeholders and test paths", () => {
  it("writes no assembly placeholder and nothing under __tests__", async () => {
    const { report } = await runJson(["feature", "notes"]);
    for (const path of [...report.created, ...report.updated]) {
      expect(path).not.toContain("__tests__");
      const content = await read(path);
      expect(content).not.toContain("Gato Project");
      expect(content).not.toContain("gato-project");
      expect(content).not.toContain("gato_project");
    }
    const timeOff = await runJson(["feature", "time-off"]);
    for (const path of timeOff.report.created) {
      expect(path).not.toContain("__tests__");
    }
  });

  it("keeps the placeholder literals out of the scaffold sources", async () => {
    const scaffoldDir = dirname(dirname(fileURLToPath(import.meta.url)));
    const sources = (await filesUnder(scaffoldDir, ".")).filter(
      (path) => !path.includes("__tests__") && path.endsWith(".ts"),
    );
    expect(sources.length).toBeGreaterThan(0);
    for (const path of sources) {
      const content = await readFile(join(scaffoldDir, path), "utf8");
      expect(content, path).not.toContain("Gato Project");
      expect(content, path).not.toContain("gato-project");
      expect(content, path).not.toContain("gato_project");
    }
  });
});

describe("usage of new feature", () => {
  it("the bundle distribution lists the feature kind with its options", () => {
    expect(usage("bundle")).toContain(
      "npm run gato -- new feature <name> [--icon <lucide-name>] [--no-page]",
    );
  });

  it("the npm distribution lists the feature kind with gato", () => {
    expect(usage("npm")).toContain(
      "gato new feature <name> [--icon <lucide-name>] [--no-page]",
    );
  });

  it("registers feature as a kind of gato new", async () => {
    const outcome = await run([]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr.startsWith("Specify what to create: ")).toBe(true);
    expect(outcome.stderr.trimEnd().split(": ")[1]?.split(", ")).toContain(
      "feature",
    );
  });
});
