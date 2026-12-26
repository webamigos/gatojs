// @vitest-environment node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const TIMEOUT = 60_000;

const ARCHITECTURE = "src/__tests__/architecture.test.ts";
const USERS_LIST = "src/features/users/services/__tests__/list.test.ts";
const USERS_FORM = "src/features/users/components/__tests__/form.test.ts";
const USERS_SERVICE = "src/features/users/services/list.ts";
const USER_CARD = "src/features/user/__tests__/card.test.ts";
const MAIL = "src/shared/lib/mail/__tests__/send.test.ts";
const MAIL_SEND = "src/shared/lib/mail/send.ts";
const PAGE = "src/app/[locale]/(app)/__tests__/page.test.ts";
const USERS_INTEGRATION =
  "src/features/users/services/__tests__/list.integration.test.ts";
const INVOICES = "src/features/invoices/__tests__/total.test.ts";
const INVOICES_INTEGRATION =
  "src/features/invoices/__tests__/total.integration.test.ts";

const UNIT_CONFIG = "vitest.config.ts";
const INTEGRATION_CONFIG = "vitest.integration.config.ts";

const DIRECTORIES_OF_THE_CONFIGS = ["scripts/lib", "src/test"];

// WHY: the integration config asks both servers for their limits when it loads. Nothing listens on
// port 1, so the answer is an immediate refusal and no server of this machine is contacted.
const CLOSED_SERVERS = {
  INTEGRATION_DATABASE_URL: "postgresql://127.0.0.1:1/fixture_test",
  INTEGRATION_REDIS_URL: "redis://127.0.0.1:1",
};

const VITEST_COULD_NOT_LOAD =
  /failed to load config|Startup Error|Failed Suites|Cannot find (module|package)/;

const GATO_FILES = [
  ARCHITECTURE,
  USERS_LIST,
  USERS_FORM,
  USERS_SERVICE,
  USER_CARD,
  MAIL,
  MAIL_SEND,
  PAGE,
  USERS_INTEGRATION,
];

const NOTE_START =
  '\nimport { writeFileSync as note } from "node:fs";\nnote(process.env.STARTED_FILE ?? "", "");\n';

let project: string;
let ranFile: string;
let startedFile: string;

beforeEach(() => {
  project = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "run-tests-")),
  );
  ranFile = path.join(project, "ran.txt");
  startedFile = path.join(project, "started.txt");
  copyTestRunner();
  noteWhenVitestReadsItsIntegrationConfig();
  linkNodeModules();
  write("package.json", '{ "name": "fixture", "private": true }\n');
  write("src/test/integration/global-setup.ts", "export default () => {};\n");
  write("src/test/integration/setup-env.ts", "export {};\n");
});

afterEach(() => {
  fs.rmSync(project, { recursive: true, force: true });
});

function write(file: string, content: string) {
  const target = path.join(project, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function copyTestRunner() {
  for (const name of fs.readdirSync(repoRoot)) {
    if (/^vitest\..*ts$/.test(name)) {
      fs.copyFileSync(path.join(repoRoot, name), path.join(project, name));
    }
  }
  for (const directory of DIRECTORIES_OF_THE_CONFIGS) {
    fs.cpSync(path.join(repoRoot, directory), path.join(project, directory), {
      recursive: true,
      filter: (source) => path.basename(source) !== "__tests__",
    });
  }
  const script = path.join(repoRoot, "scripts/run-tests.ts");
  if (fs.existsSync(script)) {
    fs.copyFileSync(script, path.join(project, "scripts/run-tests.ts"));
  }
}

function noteWhenVitestReadsItsIntegrationConfig() {
  fs.appendFileSync(path.join(project, INTEGRATION_CONFIG), NOTE_START);
}

function hashOf(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function writeConfigWithoutLeftOutTests(
  file: string,
  include: string,
  exclude: string,
) {
  write(
    file,
    [
      'import { defineConfig } from "vitest/config";',
      `export default defineConfig({ test: { include: ["${include}"], exclude: ["${exclude}"] } });`,
      NOTE_START,
    ].join("\n"),
  );
}

function linkNodeModules() {
  const target = path.join(project, "node_modules");
  fs.mkdirSync(target);
  for (const name of fs.readdirSync(path.join(repoRoot, "node_modules"))) {
    if (![".cache", ".vite", ".vite-temp"].includes(name)) {
      fs.symlinkSync(
        path.join(repoRoot, "node_modules", name),
        path.join(target, name),
      );
    }
  }
}

function contentOf(file: string): string {
  if (!file.includes(".test.")) {
    return `export const name = ${JSON.stringify(file)};\n`;
  }
  return [
    'import { appendFileSync } from "node:fs";',
    'import { it } from "vitest";',
    'it("runs", () => {',
    `  appendFileSync(process.env.RAN_FILE ?? "", ${JSON.stringify(`${file}\n`)});`,
    "});",
    "",
  ].join("\n");
}

function writeFiles(files: string[]) {
  for (const file of files) {
    write(file, contentOf(file));
  }
}

function writeState(
  files: string[],
  ejected: Record<string, { reason: string; ejectedAt: string }> = {},
) {
  const hashes = [
    ...files.map((file) => [file, hashOf(contentOf(file))]),
    ...[UNIT_CONFIG, INTEGRATION_CONFIG].map((file) => [
      file,
      hashOf(fs.readFileSync(path.join(project, file))),
    ]),
  ];
  write(
    ".gato/state.json",
    JSON.stringify({
      gatoVersion: "1.0.0",
      modules: {
        core: {
          version: "1.0.0",
          manifest: {},
          files: Object.fromEntries(hashes),
        },
      },
      projectModules: {},
      ejected,
    }),
  );
}

function newProject() {
  writeFiles(GATO_FILES);
  writeState(GATO_FILES);
}

function start(
  executable: "tsx" | "vitest",
  args: string[],
  env: Record<string, string> = {},
) {
  fs.rmSync(ranFile, { force: true });
  fs.rmSync(startedFile, { force: true });
  const inherited = Object.entries(process.env).filter(
    ([name]) =>
      !/^(VITEST|VITE_CONFIG_|STRYKER|GATO_|INTEGRATION_|NODE_ENV$|TEST$|FORCE_COLOR$)/.test(
        name,
      ),
  );
  const { status, stdout, stderr } = spawnSync(
    path.join(project, "node_modules/.bin", executable),
    args,
    {
      cwd: project,
      encoding: "utf8",
      env: {
        ...Object.fromEntries(inherited),
        NO_COLOR: "1",
        VITEST_MAX_WORKERS: "2",
        RAN_FILE: ranFile,
        STARTED_FILE: startedFile,
        ...CLOSED_SERVERS,
        ...env,
      } as unknown as NodeJS.ProcessEnv,
    },
  );
  const output = stdout + stderr;
  if (VITEST_COULD_NOT_LOAD.test(output)) {
    throw new Error(`Vitest could not load the fixture project:\n${output}`);
  }
  const ran = fs.existsSync(ranFile)
    ? fs.readFileSync(ranFile, "utf8").split("\n").filter(Boolean).sort()
    : [];
  return {
    status,
    ran,
    output,
    startedIntegration: fs.existsSync(startedFile),
  };
}

function runTests(args: string[], env?: Record<string, string>) {
  return start("tsx", ["scripts/run-tests.ts", ...args], env);
}

describe("run-tests in a project", { timeout: TIMEOUT }, () => {
  it("runs src/__tests__ and the tests of the project, and names what it left out", () => {
    newProject();
    writeFiles([INVOICES, INVOICES_INTEGRATION]);

    const { status, ran, output } = runTests(["unit"]);

    expect(ran).toEqual([
      "src/__tests__/architecture.test.ts",
      "src/features/invoices/__tests__/total.test.ts",
    ]);
    expect(output.match(/Left out .*/g)).toEqual([
      "Left out 5 GatoJS test files that this project did not change. Run them with: npm run test:all",
    ]);
    expect(status).toBe(0);
  });

  it("runs all tests of a feature with a changed file, and hands an option on to Vitest", () => {
    newProject();
    write(USERS_SERVICE, "export const changed = true;\n");

    const { status, ran, output } = runTests(["unit", "--reporter=json"]);

    expect(ran).toEqual([
      "src/__tests__/architecture.test.ts",
      "src/features/users/components/__tests__/form.test.ts",
      "src/features/users/services/__tests__/list.test.ts",
    ]);
    expect(output).toContain('"numTotalTests":3');
    expect(status).toBe(0);
  });

  it("runs the tests next to an ejected file that is still unchanged", () => {
    newProject();
    writeState(GATO_FILES, {
      [MAIL_SEND]: { reason: "own transport", ejectedAt: "2026-12-25" },
    });

    expect(runTests(["unit"]).ran).toEqual([
      "src/__tests__/architecture.test.ts",
      "src/shared/lib/mail/__tests__/send.test.ts",
    ]);
  });

  it("runs a GatoJS test that a path argument names", () => {
    newProject();

    const { status, ran, output } = runTests(["unit", "src/features/users/"]);

    expect(ran).toEqual([
      "src/features/users/components/__tests__/form.test.ts",
      "src/features/users/services/__tests__/list.test.ts",
    ]);
    expect(output).not.toContain("Left out");
    expect(status).toBe(0);
  });

  it("ends with the exit code of Vitest when a test fails", () => {
    newProject();
    write(
      INVOICES,
      'import { expect, it } from "vitest";\nit("adds the lines", () => { expect(1).toBe(2); });\n',
    );

    const { status, ran, output } = runTests(["unit"]);

    expect(ran).toEqual(["src/__tests__/architecture.test.ts"]);
    expect(output).toContain("adds the lines");
    expect(status).toBe(1);
  });

  it("leaves out more paths than a command line or a variable can hold", () => {
    const directory = `src/features/long/${"d".repeat(200)}/${"e".repeat(200)}/${"f".repeat(180)}`;
    const files = Array.from(
      { length: 1300 },
      (_, index) => `${directory}/${index}-${"g".repeat(220)}.test.ts`,
    );
    writeFiles([...files, INVOICES]);
    writeState(files);

    const { status, ran, output } = runTests(["unit"]);

    expect(ran).toEqual(["src/features/invoices/__tests__/total.test.ts"]);
    expect(output).toContain("Left out 1300 GatoJS test files");
    expect(status).toBe(0);
  });
});

describe("run-tests with everything", { timeout: TIMEOUT }, () => {
  const EVERY_UNIT_TEST = [
    "src/__tests__/architecture.test.ts",
    "src/app/[locale]/(app)/__tests__/page.test.ts",
    "src/features/user/__tests__/card.test.ts",
    "src/features/users/components/__tests__/form.test.ts",
    "src/features/users/services/__tests__/list.test.ts",
    "src/shared/lib/mail/__tests__/send.test.ts",
  ];

  it.each<[string, () => void, Record<string, string>]>([
    [
      "without .gato/state.json",
      () => fs.rmSync(path.join(project, ".gato"), { recursive: true }),
      {},
    ],
    [
      "with a .gato/state.json that is not JSON",
      () => write(".gato/state.json", "<<<<<<< project\n"),
      {},
    ],
    [
      "in the GatoJS repository",
      () => write("gato/gato.json", '{ "version": "1.0.0" }\n'),
      {},
    ],
    ["with GATO_ALL_TESTS=true", () => {}, { GATO_ALL_TESTS: "true" }],
  ])("runs every unit test %s", (_name, prepare, env) => {
    newProject();
    prepare();

    const { status, ran, output } = runTests(["unit"], env);

    expect(ran).toEqual(EVERY_UNIT_TEST);
    expect(output).not.toContain("Left out");
    expect(status).toBe(0);
  });

  it("does not change what a later run of Vitest itself sees", () => {
    newProject();

    expect(runTests(["unit"]).ran).toEqual([
      "src/__tests__/architecture.test.ts",
    ]);
    expect(start("vitest", ["run"]).ran).toEqual(EVERY_UNIT_TEST);
  });
});

describe("run-tests integration", { timeout: TIMEOUT }, () => {
  const NO_TESTS_YET = "This project has no integration tests of its own yet.";

  it("runs only the integration tests of the project", () => {
    newProject();
    writeFiles([INVOICES, INVOICES_INTEGRATION]);

    const { status, ran, output, startedIntegration } = runTests([
      "integration",
    ]);

    expect(ran).toEqual([
      "src/features/invoices/__tests__/total.integration.test.ts",
    ]);
    expect(startedIntegration).toBe(true);
    expect(output).toContain(
      "Left out 1 GatoJS test file that this project did not change. Run it with: npm run test:integration:all",
    );
    expect(output).not.toContain(NO_TESTS_YET);
    expect(status).toBe(0);
  });

  it("runs an integration test that the project has only in scripts/", () => {
    newProject();
    writeFiles(["scripts/__tests__/import.integration.test.ts"]);

    const { status, ran, output } = runTests(["integration"]);

    expect(ran).toEqual(["scripts/__tests__/import.integration.test.ts"]);
    expect(output).not.toContain(NO_TESTS_YET);
    expect(status).toBe(0);
  });

  it("runs the integration tests next to a changed GatoJS file", () => {
    newProject();
    write(USERS_SERVICE, "export const changed = true;\n");

    const { status, ran, output } = runTests(["integration"]);

    expect(ran).toEqual([
      "src/features/users/services/__tests__/list.integration.test.ts",
    ]);
    expect(output).not.toContain(NO_TESTS_YET);
    expect(status).toBe(0);
  });

  it("says that the project has none, and does not start Vitest", () => {
    newProject();
    writeFiles([INVOICES]);

    const { status, ran, output, startedIntegration } = runTests([
      "integration",
    ]);

    expect(output.trim().split("\n")).toEqual([
      "Left out 1 GatoJS test file that this project did not change. Run it with: npm run test:integration:all",
      "This project has no integration tests of its own yet.",
    ]);
    expect(startedIntegration).toBe(false);
    expect(ran).toEqual([]);
    expect(status).toBe(0);
  });
});

describe(
  "run-tests with a Vitest config of the project",
  { timeout: TIMEOUT },
  () => {
    const NO_TESTS_YET =
      "This project has no integration tests of its own yet.";
    const LEFT_OUT_ONE =
      "Left out 1 GatoJS test file that this project did not change. Run it with: npm run test:integration:all";
    const OTHER_DIRECTORY = "tests/import.integration.test.ts";

    it("starts Vitest with a changed integration config, which can read other directories", () => {
      newProject();
      writeFiles([OTHER_DIRECTORY]);
      const config = path.join(project, INTEGRATION_CONFIG);
      const shipped = fs.readFileSync(config, "utf8");
      const changed = shipped.replace(
        "const TESTS = INTEGRATION_TEST_DIRECTORIES.map(",
        'const TESTS = [...INTEGRATION_TEST_DIRECTORIES, "tests"].map(',
      );
      expect(changed).not.toBe(shipped);
      fs.writeFileSync(config, changed);

      const { status, ran, output } = runTests(["integration"]);

      expect(ran).toEqual(["tests/import.integration.test.ts"]);
      expect(output).toContain(LEFT_OUT_ONE);
      expect(output).not.toContain(NO_TESTS_YET);
      expect(status).toBe(0);
    });

    it("starts Vitest with an ejected integration config that is still unchanged, and is green without tests", () => {
      newProject();
      writeState(GATO_FILES, {
        [INTEGRATION_CONFIG]: {
          reason: "own directories",
          ejectedAt: "2026-12-25",
        },
      });

      const { status, ran, output, startedIntegration } = runTests([
        "integration",
      ]);

      expect(startedIntegration).toBe(true);
      expect(ran).toEqual([]);
      expect(output).toContain(LEFT_OUT_ONE);
      expect(output).not.toContain(NO_TESTS_YET);
      expect(status).toBe(0);
    });

    it("does not start Vitest when only the unit config is changed", () => {
      newProject();
      fs.appendFileSync(
        path.join(project, UNIT_CONFIG),
        "\nexport const own = true;\n",
      );

      const { status, output, startedIntegration } = runTests(["integration"]);

      expect(startedIntegration).toBe(false);
      expect(output).toContain(NO_TESTS_YET);
      expect(status).toBe(0);
    });

    it("runs every integration test when the config cannot leave any out, and names none as left out", () => {
      newProject();
      writeConfigWithoutLeftOutTests(
        INTEGRATION_CONFIG,
        "src/**/*.integration.test.ts",
        "dist/**",
      );

      const { status, ran, output } = runTests(["integration"]);

      expect(ran).toEqual([
        "src/features/users/services/__tests__/list.integration.test.ts",
      ]);
      expect(output).not.toContain("Left out");
      expect(output).not.toContain(NO_TESTS_YET);
      expect(status).toBe(0);
    });

    it("runs every unit test when the config cannot leave any out, and names none as left out", () => {
      newProject();
      writeConfigWithoutLeftOutTests(
        UNIT_CONFIG,
        "src/**/*.test.ts",
        "**/*.integration.test.ts",
      );

      const { status, ran, output } = runTests(["unit"]);

      expect(ran).toEqual([
        "src/__tests__/architecture.test.ts",
        "src/app/[locale]/(app)/__tests__/page.test.ts",
        "src/features/user/__tests__/card.test.ts",
        "src/features/users/components/__tests__/form.test.ts",
        "src/features/users/services/__tests__/list.test.ts",
        "src/shared/lib/mail/__tests__/send.test.ts",
      ]);
      expect(output).not.toContain("Left out");
      expect(status).toBe(0);
    });

    it("names no left out test when the config imports the list but does not use it", () => {
      newProject();
      const config = path.join(project, UNIT_CONFIG);
      const shipped = fs.readFileSync(config, "utf8");
      const changed = shipped.replace("  ...leftOutTestPatterns(),\n", "");
      expect(changed).not.toBe(shipped);
      fs.writeFileSync(config, changed);

      const { status, ran, output } = runTests(["unit"]);

      expect(ran).toHaveLength(6);
      expect(output).not.toContain("Left out");
      expect(status).toBe(0);
    });

    it("still leaves tests out of the unit suite when only the integration config is old", () => {
      newProject();
      writeConfigWithoutLeftOutTests(
        INTEGRATION_CONFIG,
        "src/**/*.integration.test.ts",
        "dist/**",
      );

      const { ran, output } = runTests(["unit"]);

      expect(ran).toEqual(["src/__tests__/architecture.test.ts"]);
      expect(output).toContain("Left out 5 GatoJS test files");
    });
  },
);

describe(
  "run-tests and the config loader of Vite",
  { timeout: TIMEOUT },
  () => {
    const NOTE_VARIABLE = [
      'import { appendFileSync } from "node:fs";',
      'import { it } from "vitest";',
      'it("notes the variable", () => {',
      "  const value = process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING;",
      '  appendFileSync(process.env.RAN_FILE ?? "", JSON.stringify(value ?? null) + "\\n");',
      "});",
      "",
    ].join("\n");

    function projectWithNotes() {
      newProject();
      write(INVOICES, NOTE_VARIABLE);
      write(INVOICES_INTEGRATION, NOTE_VARIABLE);
    }

    it.each([
      ["when it leaves tests out", ["unit"], ['"true"', ARCHITECTURE]],
      ["for a named path", ["unit", "src/features/invoices/"], ['"true"']],
      ["for the integration suite", ["integration"], ['"true"']],
    ])("turns the warning off %s", (_name, args, expected) => {
      projectWithNotes();

      const { status, ran, output } = runTests(args);

      expect(output).not.toContain("configLoader: 'native'");
      expect(ran).toEqual(expected);
      expect(status).toBe(0);
    });

    it.each([
      ["when it leaves tests out", ["unit"], ['""', ARCHITECTURE]],
      ["for a named path", ["unit", "src/features/invoices/"], ['""']],
    ])("keeps an empty value of the shell %s", (_name, args, expected) => {
      projectWithNotes();

      const { status, ran } = runTests(args, {
        VITE_CONFIG_NATIVE_IGNORE_WARNING: "",
      });

      expect(ran).toEqual(expected);
      expect(status).toBe(0);
    });
  },
);

describe("run-tests with a wrong suite", { timeout: TIMEOUT }, () => {
  it("ends with 1, names the suite and runs nothing", () => {
    newProject();

    const { status, ran, output } = runTests(["smoke"]);

    expect(ran).toEqual([]);
    expect(output).toContain("smoke");
    expect(status).toBe(1);
  });
});
