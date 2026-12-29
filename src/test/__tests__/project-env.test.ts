import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearProjectEnv, hideProjectEnvFromGatoTest } from "../project-env";

let directory: string;

function writeEnvFile(name: string, lines: readonly string[]) {
  writeFileSync(path.join(directory, name), `${lines.join("\n")}\n`);
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "gato-project-env-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

describe("clearProjectEnv", () => {
  it("removes the variables that .env and .env.local declare", () => {
    vi.stubEnv("PROBE_FROM_ENV", "a");
    vi.stubEnv("PROBE_FROM_LOCAL", "b");
    writeEnvFile(".env", ["PROBE_FROM_ENV=a"]);
    writeEnvFile(".env.local", ["PROBE_FROM_LOCAL=b"]);

    clearProjectEnv(directory);

    expect(process.env).not.toHaveProperty("PROBE_FROM_ENV");
    expect(process.env).not.toHaveProperty("PROBE_FROM_LOCAL");
  });

  it("removes a declared variable whose current value differs from the file", () => {
    vi.stubEnv("PROBE_FROM_ENV", "from the shell");
    writeEnvFile(".env", ["PROBE_FROM_ENV=from the file"]);

    clearProjectEnv(directory);

    expect(process.env).not.toHaveProperty("PROBE_FROM_ENV");
  });

  it("reads exported, quoted and empty entries, and skips comments", () => {
    vi.stubEnv("PROBE_EXPORTED", "a");
    vi.stubEnv("PROBE_QUOTED", "b # c");
    vi.stubEnv("PROBE_EMPTY", "");
    vi.stubEnv("PROBE_COMMENTED", "kept");
    writeEnvFile(".env", [
      "export PROBE_EXPORTED=a",
      'PROBE_QUOTED="b # c"',
      "PROBE_EMPTY=",
      "# PROBE_COMMENTED=x",
    ]);

    clearProjectEnv(directory);

    expect(process.env).not.toHaveProperty("PROBE_EXPORTED");
    expect(process.env).not.toHaveProperty("PROBE_QUOTED");
    expect(process.env).not.toHaveProperty("PROBE_EMPTY");
    expect(process.env.PROBE_COMMENTED).toBe("kept");
  });

  it("keeps the variables that no file declares", () => {
    vi.stubEnv("PROBE_UNDECLARED", "kept");
    writeEnvFile(".env", ["PROBE_FROM_ENV=a"]);

    clearProjectEnv(directory);

    expect(process.env.PROBE_UNDECLARED).toBe("kept");
  });

  it("keeps the variables that the test run sets itself", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("TARGET_ENV", "test");
    vi.stubEnv("LOG_LEVEL", "silent");
    writeEnvFile(".env", [
      "NODE_ENV=development",
      "TARGET_ENV=staging",
      "LOG_LEVEL=debug",
    ]);

    clearProjectEnv(directory);

    expect(process.env.NODE_ENV).toBe("test");
    expect(process.env.TARGET_ENV).toBe("test");
    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("changes nothing in a directory without env files", () => {
    vi.stubEnv("PROBE_UNDECLARED", "kept");

    expect(() => clearProjectEnv(directory)).not.toThrow();
    expect(process.env.PROBE_UNDECLARED).toBe("kept");
  });

  it("gives the variables back when the test unstubs the environment", () => {
    process.env.PROBE_RESTORED = "original";
    writeEnvFile(".env", ["PROBE_RESTORED=original"]);

    try {
      clearProjectEnv(directory);
      expect(process.env).not.toHaveProperty("PROBE_RESTORED");

      vi.unstubAllEnvs();
      expect(process.env.PROBE_RESTORED).toBe("original");
    } finally {
      delete process.env.PROBE_RESTORED;
    }
  });
});

const CONTENT = "original\n";
const HASH = "25718360e05d3c2d0963d1381e9dd4dae5fca789244ee4b9f861adcc0cc96218";
const GATO_TEST = "src/features/auth/__tests__/sign-up.test.ts";
const ARCHITECTURE_TEST = "src/__tests__/architecture/email-catalog.test.ts";
const PROJECT_TEST = "src/features/partners/__tests__/partners.test.ts";
const TOUCHED = [
  "MAIL_PROVIDER",
  "PROBE_LOCAL",
  "PROBE_UNDECLARED",
  "LOG_LEVEL",
  "NODE_ENV",
  "TARGET_ENV",
];

describe("hideProjectEnvFromGatoTest", () => {
  let saved: Record<string, string | undefined>;

  function writeTest(file: string, content: string = CONTENT): string {
    const target = path.join(directory, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    return target;
  }

  function recordInState(file: string): void {
    mkdirSync(path.join(directory, ".gato"), { recursive: true });
    writeFileSync(
      path.join(directory, ".gato/state.json"),
      JSON.stringify({ modules: { core: { files: { [file]: HASH } } } }),
    );
  }

  function gatoTest(): string {
    recordInState(GATO_TEST);
    return writeTest(GATO_TEST);
  }

  beforeEach(() => {
    saved = Object.fromEntries(
      TOUCHED.map((name) => [name, process.env[name]]),
    );
    vi.stubEnv("STRYKER_MUTATOR_WORKER", undefined);
    process.env.MAIL_PROVIDER = "partners";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const name of TOUCHED) {
      if (saved[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = saved[name];
      }
    }
  });

  it("removes MAIL_PROVIDER that the project's .env declares from a GatoJS test", () => {
    writeEnvFile(".env", ["MAIL_PROVIDER=partners"]);

    hideProjectEnvFromGatoTest(gatoTest(), directory);

    expect(process.env).not.toHaveProperty("MAIL_PROVIDER");
  });

  it("removes a variable that the project's .env.local declares from a GatoJS test", () => {
    process.env.PROBE_LOCAL = "b";
    writeEnvFile(".env.local", ["PROBE_LOCAL=b"]);

    hideProjectEnvFromGatoTest(gatoTest(), directory);

    expect(process.env).not.toHaveProperty("PROBE_LOCAL");
  });

  it("keeps LOG_LEVEL, NODE_ENV and TARGET_ENV that the test run sets itself", () => {
    process.env.LOG_LEVEL = "silent";
    Reflect.set(process.env, "NODE_ENV", "test");
    process.env.TARGET_ENV = "test";
    writeEnvFile(".env", [
      "LOG_LEVEL=debug",
      "NODE_ENV=development",
      "TARGET_ENV=staging",
    ]);

    hideProjectEnvFromGatoTest(gatoTest(), directory);

    expect(process.env.LOG_LEVEL).toBe("silent");
    expect(process.env.NODE_ENV).toBe("test");
    expect(process.env.TARGET_ENV).toBe("test");
  });

  it("keeps a variable that no env file declares", () => {
    process.env.PROBE_UNDECLARED = "kept";
    writeEnvFile(".env", ["MAIL_PROVIDER=partners"]);

    hideProjectEnvFromGatoTest(gatoTest(), directory);

    expect(process.env.PROBE_UNDECLARED).toBe("kept");
  });

  it("keeps the project's env in a GatoJS test that the project changed", () => {
    writeEnvFile(".env", ["MAIL_PROVIDER=partners"]);
    recordInState(GATO_TEST);

    hideProjectEnvFromGatoTest(writeTest(GATO_TEST, "changed\n"), directory);

    expect(process.env.MAIL_PROVIDER).toBe("partners");
  });

  it("keeps the project's env in a test of the project", () => {
    writeEnvFile(".env", ["MAIL_PROVIDER=partners"]);
    recordInState(GATO_TEST);

    hideProjectEnvFromGatoTest(writeTest(PROJECT_TEST), directory);

    expect(process.env.MAIL_PROVIDER).toBe("partners");
  });

  it("keeps the project's env in a GatoJS architecture test, which checks the project itself", () => {
    writeEnvFile(".env", ["MAIL_PROVIDER=partners"]);
    recordInState(ARCHITECTURE_TEST);

    hideProjectEnvFromGatoTest(writeTest(ARCHITECTURE_TEST), directory);

    expect(process.env.MAIL_PROVIDER).toBe("partners");
  });

  it("removes nothing when there is no test path", () => {
    writeEnvFile(".env", ["MAIL_PROVIDER=partners"]);
    gatoTest();
    const { testPath } = expect.getState();
    expect.setState({ testPath: undefined });

    try {
      hideProjectEnvFromGatoTest(undefined, directory);
    } finally {
      expect.setState({ testPath });
    }

    expect(process.env.MAIL_PROVIDER).toBe("partners");
  });

  it("removes nothing and does not throw in a project without .env and .env.local", () => {
    const testFile = gatoTest();

    expect(() => hideProjectEnvFromGatoTest(testFile, directory)).not.toThrow();
    expect(process.env.MAIL_PROVIDER).toBe("partners");
  });

  it("does not give a removed variable back when the test unstubs the environment", () => {
    writeEnvFile(".env", ["MAIL_PROVIDER=partners"]);

    hideProjectEnvFromGatoTest(gatoTest(), directory);
    vi.stubEnv("MAIL_PROVIDER", "console");
    vi.unstubAllEnvs();

    expect(process.env).not.toHaveProperty("MAIL_PROVIDER");
  });
});
