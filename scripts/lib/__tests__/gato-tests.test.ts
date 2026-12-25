// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  excludePattern,
  isUnchangedGatoFile,
  leftOutMessage,
  runsEveryTest,
  testsOfSuite,
  unchangedGatoTests,
} from "../gato-tests";

const requireFromVitest = createRequire(
  createRequire(import.meta.url).resolve("vitest"),
);
const { isMatch } = requireFromVitest("picomatch") as {
  isMatch: (file: string, patterns: string | string[]) => boolean;
};
const { globSync } = requireFromVitest("tinyglobby") as {
  globSync: (
    patterns: string[],
    options: {
      cwd: string;
      dot: boolean;
      ignore: string[];
      expandDirectories: boolean;
    },
  ) => string[];
};

const ORIGINAL = "original\n";
const ORIGINAL_HASH =
  "25718360e05d3c2d0963d1381e9dd4dae5fca789244ee4b9f861adcc0cc96218";
const EMPTY_HASH =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const BINARY_HASH =
  "5a741968f40e57485ed6e1a1af381adeb2714223c35acedf1ad0670e42df2eb5";

const USERS_TEST = "src/features/users/services/__tests__/list.test.ts";
const USERS_SERVICE = "src/features/users/services/list.ts";
const USERS_DIALOG_TEST =
  "src/features/users/components/__tests__/dialog.test.tsx";
const ACCOUNT_TEST = "src/features/account/__tests__/account.test.ts";

type Project = {
  files: string[];
  changed?: string[];
  missing?: string[];
  ejected?: string[];
  recorded?: Record<string, string>;
};

function stateOf({ files, ejected = [], recorded = {} }: Project) {
  return {
    gatoVersion: "1.0.0",
    modules: {
      core: {
        version: "1.0.0",
        manifest: {},
        files: {
          ...Object.fromEntries(files.map((file) => [file, ORIGINAL_HASH])),
          ...recorded,
        },
      },
    },
    projectModules: {},
    ejected: Object.fromEntries(
      ejected.map((file) => [
        file,
        { reason: "own version", ejectedAt: "2026-12-25" },
      ]),
    ),
  };
}

function leftOut(project: Project): string[] {
  return unchangedGatoTests({
    state: stateOf(project),
    readProject: (file) => {
      if (project.missing?.includes(file)) {
        return null;
      }
      return Buffer.from(
        project.changed?.includes(file) ? "changed\n" : ORIGINAL,
      );
    },
  });
}

describe("unchangedGatoTests: which files are tests", () => {
  it("leaves out unit and integration tests of an unchanged project", () => {
    expect(
      leftOut({
        files: [
          USERS_SERVICE,
          USERS_TEST,
          USERS_DIALOG_TEST,
          "src/features/users/services/__tests__/list.integration.test.ts",
          "scripts/lib/__tests__/task-mode.test.ts",
          "packages/env/src/__tests__/url.test.ts",
          "e2e/__tests__/mail.test.ts",
        ],
      }),
    ).toEqual([
      "e2e/__tests__/mail.test.ts",
      "packages/env/src/__tests__/url.test.ts",
      "scripts/lib/__tests__/task-mode.test.ts",
      "src/features/users/components/__tests__/dialog.test.tsx",
      "src/features/users/services/__tests__/list.integration.test.ts",
      "src/features/users/services/__tests__/list.test.ts",
    ]);
  });

  it("does not take files with similar names for tests", () => {
    expect(
      leftOut({
        files: [
          "src/features/users/__tests__/fixtures.ts",
          "src/features/users/__tests__/list.test.ts.snap",
          "src/features/users/__tests__/list.test.mjs",
          "src/features/users/__tests__/list.spec.ts",
          "src/features/users/latest.ts",
          "src/features/users/mytest.ts",
        ],
      }),
    ).toEqual([]);
  });

  it("sorts by code point across modules, whatever the order in the state", () => {
    const files = (...paths: string[]) => ({
      files: Object.fromEntries(paths.map((file) => [file, ORIGINAL_HASH])),
    });

    expect(
      unchangedGatoTests({
        state: {
          modules: {
            zeta: files("src/app/z.test.ts", "src/app/[locale]/a.test.ts"),
            alpha: files("src/app/b.test.ts", "src/app/B.test.ts"),
          },
          ejected: {},
        },
        readProject: () => Buffer.from(ORIGINAL),
      }),
    ).toEqual([
      "src/app/B.test.ts",
      "src/app/[locale]/a.test.ts",
      "src/app/b.test.ts",
      "src/app/z.test.ts",
    ]);
  });

  it("never names a test that only projectModules lists", () => {
    const state = {
      ...stateOf({ files: [USERS_TEST] }),
      projectModules: {
        invoices: {
          manifest: { files: ["src/features/invoices/**"] },
          files: {
            "src/features/invoices/__tests__/total.test.ts": ORIGINAL_HASH,
          },
        },
      },
    };

    expect(
      unchangedGatoTests({ state, readProject: () => Buffer.from(ORIGINAL) }),
    ).toEqual(["src/features/users/services/__tests__/list.test.ts"]);
  });

  it("always runs the tests under src/__tests__, at any depth", () => {
    expect(
      leftOut({
        files: [
          "src/__tests__/guard.test.ts",
          "src/__tests__/architecture/no-comments.test.ts",
          "src/__tests__/guard.integration.test.ts",
        ],
      }),
    ).toEqual([]);
  });

  it("leaves out the tests of other directories named __tests__", () => {
    expect(
      leftOut({
        files: [
          "src/app/__tests__/page.test.ts",
          "packages/env/src/__tests__/url.test.ts",
          "src/__tests__extra/x.test.ts",
        ],
      }),
    ).toEqual([
      "packages/env/src/__tests__/url.test.ts",
      "src/__tests__extra/x.test.ts",
      "src/app/__tests__/page.test.ts",
    ]);
  });
});

describe("unchangedGatoTests: tests of what the project writes", () => {
  it("never leaves out a test named .project, in the core or in a module", () => {
    expect(
      leftOut({
        files: [
          "src/shared/lib/events/__tests__/payloads.project.test.ts",
          "src/features/users/__tests__/columns.project.test.tsx",
          "src/features/users/__tests__/rows.project.integration.test.ts",
          "scripts/lib/__tests__/names.project.test.ts",
          "packages/env/src/__tests__/names.integration.project.test.ts",
          USERS_TEST,
        ],
      }),
    ).toEqual(["src/features/users/services/__tests__/list.test.ts"]);
  });

  it("leaves out tests whose name only resembles it", () => {
    expect(
      leftOut({
        files: [
          "src/features/users/__tests__/a-project.test.ts",
          "src/features/users/__tests__/b.projects.test.ts",
          "src/features/users/__tests__/c.project.more.test.ts",
          "src/features/users/__tests__/d.project.integration.test.tsx",
          "src/features/users/__tests__/eXproject.test.ts",
          "src/features/users/__tests__/f.myproject.integration.test.ts",
          "src/features/users/__tests__/project.integration.test.ts",
          "src/features/users/__tests__/project.test.ts",
          "src/features/x.project.test.ts/__tests__/g.test.ts",
        ],
      }),
    ).toEqual([
      "src/features/users/__tests__/a-project.test.ts",
      "src/features/users/__tests__/b.projects.test.ts",
      "src/features/users/__tests__/c.project.more.test.ts",
      "src/features/users/__tests__/d.project.integration.test.tsx",
      "src/features/users/__tests__/eXproject.test.ts",
      "src/features/users/__tests__/f.myproject.integration.test.ts",
      "src/features/users/__tests__/project.integration.test.ts",
      "src/features/users/__tests__/project.test.ts",
      "src/features/x.project.test.ts/__tests__/g.test.ts",
    ]);
  });

  it("still runs the other tests of the feature when such a test is changed", () => {
    const columns = "src/features/users/__tests__/columns.project.test.ts";

    expect(
      leftOut({
        files: [columns, USERS_TEST, ACCOUNT_TEST],
        changed: [columns],
      }),
    ).toEqual(["src/features/account/__tests__/account.test.ts"]);
  });
});

describe("unchangedGatoTests: what counts as changed", () => {
  const files = [USERS_SERVICE, USERS_TEST, USERS_DIALOG_TEST, ACCOUNT_TEST];

  it("runs all tests of a feature with a changed file", () => {
    expect(leftOut({ files, changed: [USERS_SERVICE] })).toEqual([
      "src/features/account/__tests__/account.test.ts",
    ]);
  });

  it("runs all tests of a feature with a missing file", () => {
    expect(leftOut({ files, missing: [USERS_SERVICE] })).toEqual([
      "src/features/account/__tests__/account.test.ts",
    ]);
  });

  it("runs all tests of a feature with an ejected file that is still unchanged", () => {
    expect(leftOut({ files, ejected: [USERS_SERVICE] })).toEqual([
      "src/features/account/__tests__/account.test.ts",
    ]);
  });

  it("runs a changed test and the other tests of its feature", () => {
    expect(leftOut({ files, changed: [USERS_TEST] })).toEqual([
      "src/features/account/__tests__/account.test.ts",
    ]);
  });

  it("tells a missing file from an empty one", () => {
    const marker = "src/features/users/marker.ts";
    const state = stateOf({ files, recorded: { [marker]: EMPTY_HASH } });
    const readMarkerAs = (marked: Buffer | null) =>
      unchangedGatoTests({
        state,
        readProject: (file) =>
          file === marker ? marked : Buffer.from(ORIGINAL),
      });

    expect(readMarkerAs(Buffer.from(""))).toEqual([
      "src/features/account/__tests__/account.test.ts",
      "src/features/users/components/__tests__/dialog.test.tsx",
      "src/features/users/services/__tests__/list.test.ts",
    ]);
    expect(readMarkerAs(null)).toEqual([
      "src/features/account/__tests__/account.test.ts",
    ]);
  });

  it("compares bytes, not decoded text", () => {
    const logo = "src/features/users/assets/logo.png";

    expect(
      unchangedGatoTests({
        state: stateOf({ files, recorded: { [logo]: BINARY_HASH } }),
        readProject: (file) =>
          file === logo
            ? Buffer.from([0xff, 0xfe, 0x00, 0x80])
            : Buffer.from(ORIGINAL),
      }),
    ).toEqual([
      "src/features/account/__tests__/account.test.ts",
      "src/features/users/components/__tests__/dialog.test.tsx",
      "src/features/users/services/__tests__/list.test.ts",
    ]);
  });

  it("runs the tests of a feature when another module owns the changed file", () => {
    expect(
      unchangedGatoTests({
        state: {
          modules: {
            core: { files: { [USERS_TEST]: ORIGINAL_HASH } },
            extra: { files: { [USERS_SERVICE]: ORIGINAL_HASH } },
          },
          ejected: {},
        },
        readProject: (file) =>
          Buffer.from(file === USERS_SERVICE ? "changed\n" : ORIGINAL),
      }),
    ).toEqual([]);
  });

  it.each(["managed", "seed"])(
    "never leaves out a test recorded as %s",
    (value) => {
      expect(
        leftOut({
          files: [ACCOUNT_TEST],
          recorded: { [USERS_TEST]: value },
        }),
      ).toEqual(["src/features/account/__tests__/account.test.ts"]);
    },
  );

  it.each(["managed", "seed"])(
    "does not count a file recorded as %s as changed or missing",
    (value) => {
      const recorded = {
        "src/features/users/config.ts": value,
        "src/features/account/config.ts": value,
      };

      expect(
        leftOut({
          files,
          recorded,
          changed: ["src/features/users/config.ts"],
          missing: ["src/features/account/config.ts"],
        }),
      ).toEqual([
        "src/features/account/__tests__/account.test.ts",
        "src/features/users/components/__tests__/dialog.test.tsx",
        "src/features/users/services/__tests__/list.test.ts",
      ]);
    },
  );
});

describe("unchangedGatoTests: which files it reads", () => {
  it("reads only src, scripts, packages and e2e", () => {
    const read: string[] = [];

    unchangedGatoTests({
      state: stateOf({
        files: [
          USERS_SERVICE,
          "scripts/dev.ts",
          "packages/env/src/url.ts",
          "e2e/env.ts",
          "Dockerfile",
          "package.json",
          "prisma/schema/auth.prisma",
          ".github/workflows/ci.yml",
          "src-extra/a.ts",
          "docs/src/a.ts",
        ],
      }),
      readProject: (file) => {
        read.push(file);
        return Buffer.from(ORIGINAL);
      },
    });

    expect([...new Set(read)].sort()).toEqual([
      "e2e/env.ts",
      "packages/env/src/url.ts",
      "scripts/dev.ts",
      "src/features/users/services/list.ts",
    ]);
  });

  it("is not affected by a changed, missing or ejected file outside them", () => {
    expect(
      leftOut({
        files: [
          USERS_TEST,
          "package.json",
          "prisma/schema/auth.prisma",
          "Dockerfile",
        ],
        changed: ["package.json"],
        missing: ["prisma/schema/auth.prisma"],
        ejected: ["Dockerfile"],
      }),
    ).toEqual(["src/features/users/services/__tests__/list.test.ts"]);
  });
});

describe("unchangedGatoTests: the area of a changed file", () => {
  it("does not reach a feature whose name starts with the same text", () => {
    const user = "src/features/user/a.ts";

    expect(
      leftOut({
        files: [user, "src/features/user/a.test.ts", USERS_TEST],
        changed: [user],
      }),
    ).toEqual(["src/features/users/services/__tests__/list.test.ts"]);
  });

  it.each([
    ["src/shared/lib/auth/roles/deep/a.ts", "src/shared/lib/auth"],
    ["src/shared/components/table/parts/a.tsx", "src/shared/components/table"],
    ["packages/env/src/deep/a.ts", "packages/env"],
  ])("for %s it is all of %s", (changed, area) => {
    expect(
      leftOut({
        files: [
          changed,
          `${area}/x.test.ts`,
          `${area}/__tests__/x.test.ts`,
          `${area}/other/deep/__tests__/x.test.ts`,
          `${area}-more/__tests__/x.test.ts`,
        ],
        changed: [changed],
      }),
    ).toEqual([`${area}-more/__tests__/x.test.ts`]);
  });

  it("of a shared library does not reach another library or component", () => {
    expect(
      leftOut({
        files: [
          "src/shared/lib/auth/a.ts",
          "src/shared/lib/__tests__/utils.test.ts",
          "src/shared/lib/mail/__tests__/send.test.ts",
          "src/shared/components/auth/__tests__/form.test.tsx",
          "src/features/auth/__tests__/auth.test.ts",
        ],
        changed: ["src/shared/lib/auth/a.ts"],
      }),
    ).toEqual([
      "src/features/auth/__tests__/auth.test.ts",
      "src/shared/components/auth/__tests__/form.test.tsx",
      "src/shared/lib/__tests__/utils.test.ts",
      "src/shared/lib/mail/__tests__/send.test.ts",
    ]);
  });

  it.each([
    ["src/shared/lib/utils.ts", "src/shared/lib"],
    ["src/shared/components/logo.tsx", "src/shared/components"],
    ["src/shared/utils/money.ts", "src/shared/utils"],
    ["src/app/[locale]/(app)/users/page.tsx", "src/app/[locale]/(app)/users"],
    ["scripts/dev.ts", "scripts"],
    ["scripts/lib/task-mode.ts", "scripts/lib"],
    ["e2e/env.ts", "e2e"],
  ])(
    "for %s it is only its directory and the __tests__ in it",
    (changed, directory) => {
      expect(
        leftOut({
          files: [
            changed,
            `${directory}/x.test.ts`,
            `${directory}/__tests__/x.test.ts`,
            `${directory}/deeper/x.test.ts`,
            `${directory}/deeper/__tests__/x.test.ts`,
          ],
          changed: [changed],
        }),
      ).toEqual([
        `${directory}/deeper/__tests__/x.test.ts`,
        `${directory}/deeper/x.test.ts`,
      ]);
    },
  );

  it("does not take a feature path in the middle of another path for the feature", () => {
    expect(
      leftOut({
        files: [
          "e2e/src/features/users/helper.ts",
          "e2e/src/features/users/helper.test.ts",
          USERS_TEST,
        ],
        changed: ["e2e/src/features/users/helper.ts"],
      }),
    ).toEqual(["src/features/users/services/__tests__/list.test.ts"]);
  });

  it("does not reach a directory whose name starts with the same text", () => {
    expect(
      leftOut({
        files: [
          "src/shared/utils/money.ts",
          "src/shared/utils-more/x.test.ts",
          "src/shared/utils-more/__tests__/x.test.ts",
        ],
        changed: ["src/shared/utils/money.ts"],
      }),
    ).toEqual([
      "src/shared/utils-more/__tests__/x.test.ts",
      "src/shared/utils-more/x.test.ts",
    ]);
  });

  it("of a page does not reach the parent directory", () => {
    expect(
      leftOut({
        files: [
          "src/app/[locale]/users/page.tsx",
          "src/app/[locale]/__tests__/layout.test.tsx",
          "src/app/[locale]/users/__tests__/page.test.tsx",
        ],
        changed: ["src/app/[locale]/users/page.tsx"],
      }),
    ).toEqual(["src/app/[locale]/__tests__/layout.test.tsx"]);
  });

  it("joins the areas of all changed files", () => {
    expect(
      leftOut({
        files: [
          USERS_SERVICE,
          USERS_TEST,
          ACCOUNT_TEST,
          "src/shared/lib/mail/send.ts",
          "src/shared/lib/mail/__tests__/send.test.ts",
          "scripts/__tests__/dev.test.ts",
        ],
        changed: [USERS_SERVICE],
        ejected: ["src/shared/lib/mail/send.ts"],
      }),
    ).toEqual([
      "scripts/__tests__/dev.test.ts",
      "src/features/account/__tests__/account.test.ts",
    ]);
  });
});

describe("unchangedGatoTests: a state with an unexpected shape", () => {
  const files = { [USERS_TEST]: ORIGINAL_HASH };

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["a string", "state"],
    ["a number", 1],
    ["an array", []],
    ["no modules", { ejected: {} }],
    ["modules null", { modules: null, ejected: {} }],
    ["modules a string", { modules: "core", ejected: {} }],
    ["modules an array", { modules: [{ files }], ejected: {} }],
    ["no module", { modules: {}, ejected: {} }],
    ["a module null", { modules: { core: null }, ejected: {} }],
    ["a module without files", { modules: { core: {} }, ejected: {} }],
    ["files null", { modules: { core: { files: null } }, ejected: {} }],
    [
      "files an array",
      { modules: { core: { files: [USERS_TEST] } }, ejected: {} },
    ],
    [
      "files a string",
      { modules: { core: { files: USERS_TEST } }, ejected: {} },
    ],
    [
      "a hash that is not a string",
      { modules: { core: { files: { [USERS_TEST]: 5 } } }, ejected: {} },
    ],
    [
      "one broken module next to a good one",
      { modules: { core: { files }, demo: { files: 5 } }, ejected: {} },
    ],
    ["ejected a string", { modules: { core: { files } }, ejected: "none" }],
  ])("%s leaves nothing out", (_name, state) => {
    expect(
      unchangedGatoTests({ state, readProject: () => Buffer.from(ORIGINAL) }),
    ).toEqual([]);
  });
});

describe("unchangedGatoTests: a state without ejected", () => {
  it("has no ejected files", () => {
    expect(
      unchangedGatoTests({
        state: {
          modules: { core: { files: { [USERS_TEST]: ORIGINAL_HASH } } },
        },
        readProject: () => Buffer.from(ORIGINAL),
      }),
    ).toEqual(["src/features/users/services/__tests__/list.test.ts"]);
  });
});

describe("isUnchangedGatoFile", () => {
  const CONFIG = "vitest.integration.config.ts";
  let project: string;

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), "unchanged-gato-file-"));
  });

  afterEach(() => {
    fs.rmSync(project, { recursive: true, force: true });
  });

  function isUnchanged(state: unknown): boolean {
    return isUnchangedGatoFile(CONFIG, {
      state,
      readProject: (file) => {
        const target = path.join(project, file);
        return fs.existsSync(target) ? fs.readFileSync(target) : null;
      },
    });
  }

  function writeConfig(content: string) {
    fs.writeFileSync(path.join(project, CONFIG), content);
  }

  it("is true for a file with the recorded content", () => {
    writeConfig("original\n");

    expect(isUnchanged(stateOf({ files: [CONFIG] }))).toBe(true);
  });

  it("is false for a file with other content", () => {
    writeConfig("changed\n");

    expect(isUnchanged(stateOf({ files: [CONFIG] }))).toBe(false);
  });

  it("is false for a file that the project deleted", () => {
    expect(isUnchanged(stateOf({ files: [CONFIG] }))).toBe(false);
  });

  it("is false for an ejected file that still has the recorded content", () => {
    writeConfig("original\n");

    expect(isUnchanged(stateOf({ files: [CONFIG], ejected: [CONFIG] }))).toBe(
      false,
    );
  });

  it("is true when only another file is ejected", () => {
    writeConfig("original\n");

    expect(
      isUnchanged(
        stateOf({ files: [CONFIG, USERS_TEST], ejected: [USERS_TEST] }),
      ),
    ).toBe(true);
  });

  it("is false for a file that no module records", () => {
    writeConfig("original\n");

    expect(isUnchanged(stateOf({ files: [USERS_TEST] }))).toBe(false);
  });

  it.each(["managed", "seed"])(
    "is false for a file recorded as %s",
    (value) => {
      writeConfig("original\n");

      expect(
        isUnchanged(stateOf({ files: [], recorded: { [CONFIG]: value } })),
      ).toBe(false);
    },
  );

  it("finds the file in any of the modules", () => {
    writeConfig("original\n");

    expect(
      isUnchanged({
        modules: {
          users: { files: { [USERS_TEST]: ORIGINAL_HASH } },
          core: { files: { [CONFIG]: ORIGINAL_HASH } },
        },
        ejected: {},
      }),
    ).toBe(true);
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["without modules", { ejected: {} }],
    [
      "with ejected a string",
      {
        modules: { core: { files: { [CONFIG]: ORIGINAL_HASH } } },
        ejected: "none",
      },
    ],
  ])("is false for a state %s", (_name, state) => {
    writeConfig("original\n");

    expect(isUnchanged(state)).toBe(false);
  });
});

describe("testsOfSuite", () => {
  const paths = [
    "src/b.test.ts",
    "src/a.integration.test.ts",
    "src/a.test.tsx",
    "src/integration/c.test.ts",
    "src/my-integration.test.ts",
    "src/d.integration.test.tsx",
  ];

  it("integration has the *.integration.test.ts files", () => {
    expect(testsOfSuite(paths, "integration")).toEqual([
      "src/a.integration.test.ts",
    ]);
  });

  it("unit has the rest", () => {
    expect(testsOfSuite(paths, "unit")).toEqual([
      "src/b.test.ts",
      "src/a.test.tsx",
      "src/integration/c.test.ts",
      "src/my-integration.test.ts",
      "src/d.integration.test.tsx",
    ]);
  });
});

describe("runsEveryTest", () => {
  const inProject = {
    isGatoRepository: false,
    allTests: undefined,
    args: [] as string[],
  };

  it("is false in a project without arguments", () => {
    expect(runsEveryTest(inProject)).toBe(false);
  });

  it("is true in the GatoJS repository", () => {
    expect(runsEveryTest({ ...inProject, isGatoRepository: true })).toBe(true);
  });

  it.each<[string | undefined, boolean]>([
    ["true", true],
    ["false", false],
    ["", false],
    ["1", false],
    ["TRUE", false],
    [undefined, false],
  ])("with GATO_ALL_TESTS %j is %s", (allTests, expected) => {
    expect(runsEveryTest({ ...inProject, allTests })).toBe(expected);
  });

  it.each<[string[], boolean]>([
    [["src/features/users"], true],
    [["users"], true],
    [["--reporter=dot", "src/features/users"], true],
    [["--reporter=dot"], false],
    [["-u"], false],
    [["--coverage", "--bail=1"], false],
  ])("with the arguments %j is %s", (args, expected) => {
    expect(runsEveryTest({ ...inProject, args })).toBe(expected);
  });
});

describe("leftOutMessage", () => {
  it.each([
    [
      1412,
      "unit",
      "Left out 1412 GatoJS test files that this project did not change. Run them with: npm run test:all",
    ],
    [
      1,
      "unit",
      "Left out 1 GatoJS test file that this project did not change. Run it with: npm run test:all",
    ],
    [
      2,
      "integration",
      "Left out 2 GatoJS test files that this project did not change. Run them with: npm run test:integration:all",
    ],
    [
      1,
      "integration",
      "Left out 1 GatoJS test file that this project did not change. Run it with: npm run test:integration:all",
    ],
  ] as const)("for %i files of the %s suite", (count, suite, message) => {
    expect(leftOutMessage(count, suite)).toBe(message);
  });
});

describe("excludePattern", () => {
  let directory: string | undefined;

  afterEach(() => {
    if (directory !== undefined) {
      fs.rmSync(directory, { recursive: true, force: true });
      directory = undefined;
    }
  });

  it.each([
    ["src/app/[locale]/(app)/x.test.tsx", "src/app/l/app/x.test.tsx"],
    ["src/app/[locale]/x.test.ts", "src/app/o/x.test.ts"],
    ["src/app/(app)/x.test.ts", "src/app/app/x.test.ts"],
    ["src/app/[...slug]/x.test.ts", "src/app/s/x.test.ts"],
    ["src/app/{a,b}/x.test.ts", "src/app/a/x.test.ts"],
    ["src/app/a*/x.test.ts", "src/app/abc/x.test.ts"],
    ["src/app/a?/x.test.ts", "src/app/ab/x.test.ts"],
    ["!src/x.test.ts", "src/y.test.ts"],
  ])("the pattern of %s matches it and not %s", (file, other) => {
    expect(isMatch(file, excludePattern(file))).toBe(true);
    expect(isMatch(other, excludePattern(file))).toBe(false);
  });

  it("makes the file search of Vitest skip that file only", () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "exclude-pattern-"));
    for (const folder of [
      "src/app/[locale]/(app)",
      "src/app/[...slug]",
      "src/app/@modal/(.)photo",
      "src/app/l/app",
    ]) {
      fs.mkdirSync(path.join(directory, folder), { recursive: true });
      fs.writeFileSync(path.join(directory, folder, "x.test.ts"), "");
    }

    expect(
      globSync(["src/**/*.test.ts"], {
        cwd: directory,
        dot: true,
        expandDirectories: false,
        ignore: [
          excludePattern("src/app/[locale]/(app)/x.test.ts"),
          excludePattern("src/app/[...slug]/x.test.ts"),
          excludePattern("src/app/@modal/(.)photo/x.test.ts"),
        ],
      }),
    ).toEqual(["src/app/l/app/x.test.ts"]);
  });

  const segment = fc
    .array(fc.constantFrom(..."abXY01._-[]()!*?{}+@|$^, '~#&="), {
      minLength: 1,
      maxLength: 8,
    })
    .map((characters) => characters.join(""))
    .filter((name) => name !== "." && name !== "..");
  const testPath = fc
    .array(segment, { minLength: 1, maxLength: 4 })
    .map((segments) => `src/${segments.join("/")}.test.ts`);

  test.prop([testPath])("matches its own path", (file) => {
    expect(isMatch(file, excludePattern(file))).toBe(true);
  });

  test.prop([testPath, testPath])("matches no other path", (file, other) => {
    fc.pre(file !== other);
    expect(isMatch(other, excludePattern(file))).toBe(false);
  });
});
