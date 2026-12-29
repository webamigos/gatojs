import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  parseStateFile,
  readState,
  renderState,
  writeState,
} from "../state.js";
import type { GatoState } from "../schema.js";

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "gato-repository-path-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const MINIMAL_STATE = { gatoVersion: "0.0.0", gatoFormat: 13, modules: {} };

function rawState(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ ...MINIMAL_STATE, ...extra });
}

async function writeRawState(dir: string, raw: string): Promise<void> {
  await mkdir(join(dir, ".gato"), { recursive: true });
  await writeFile(join(dir, ".gato/state.json"), raw);
}

async function errorOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "no error";
}

const STATE: GatoState = {
  kitVersion: "0.113.0",
  kitRepo: "https://github.com/webamigos/gatojs.git",
  kitFormat: 28,
  project: { name: "Shop", slug: "shop" },
  locales: ["en"],
  defaultLocale: "en",
  modules: {},
  projectModules: {},
  ejected: {},
};

describe("the repositoryPath of .gato/state.json", () => {
  it.each(["frontend", "apps/web", "apps/web/frontend", "..frontend"])(
    "accepts %s",
    (repositoryPath) => {
      expect(parseStateFile(rawState({ repositoryPath })).repositoryPath).toBe(
        repositoryPath,
      );
    },
  );

  it.each([
    "../x",
    "..",
    "frontend/..",
    "apps/../web",
    "/abs",
    "/",
    "a\\b",
    "",
    ".",
    "a//b",
    "a/./b",
    "./frontend",
    "frontend/",
    "a\n..",
    "frontend\nmain",
  ])("rejects %j", (repositoryPath) => {
    expect(() => parseStateFile(rawState({ repositoryPath }))).toThrow(
      /repositoryPath/,
    );
  });

  it("is absent when the state does not name it", () => {
    expect(parseStateFile(rawState()).repositoryPath).toBeUndefined();
  });

  it("makes readState fail with an error naming repositoryPath", async () => {
    await writeRawState(tmp, rawState({ repositoryPath: "../x" }));
    expect(await errorOf(readState(tmp))).toMatch(/repositoryPath/);
  });

  const segment = fc.stringMatching(/^[a-z0-9][a-z0-9._-]{0,7}$/);

  test.prop([fc.array(segment, { minLength: 1, maxLength: 4 })])(
    "accepts every relative path of plain folder names",
    (segments) => {
      const repositoryPath = segments.join("/");
      expect(parseStateFile(rawState({ repositoryPath })).repositoryPath).toBe(
        repositoryPath,
      );
    },
  );

  test.prop([
    fc.array(segment, { maxLength: 3 }),
    fc.array(segment, { maxLength: 3 }),
  ])("rejects every path with a .. segment", (before, after) => {
    const repositoryPath = [...before, "..", ...after].join("/");
    expect(() => parseStateFile(rawState({ repositoryPath }))).toThrow(
      /repositoryPath/,
    );
  });

  test.prop([fc.array(segment, { minLength: 1, maxLength: 3 })])(
    "rejects every absolute path",
    (segments) => {
      const repositoryPath = `/${segments.join("/")}`;
      expect(() => parseStateFile(rawState({ repositoryPath }))).toThrow(
        /repositoryPath/,
      );
    },
  );
});

describe("renderState and repositoryPath", () => {
  it("writes repositoryPath right after project", () => {
    const rendered = JSON.parse(
      renderState({ ...STATE, repositoryPath: "frontend" }),
    ) as Record<string, unknown>;
    expect(Object.keys(rendered)).toEqual([
      "gatoVersion",
      "gatoRepo",
      "gatoFormat",
      "project",
      "repositoryPath",
      "locales",
      "defaultLocale",
      "modules",
      "projectModules",
      "ejected",
    ]);
    expect(rendered.repositoryPath).toBe("frontend");
  });

  it("leaves the key out when it is not set", () => {
    expect(renderState(STATE)).not.toContain("repositoryPath");
  });

  it("keeps repositoryPath through writeState and readState", async () => {
    await writeState(tmp, { ...STATE, repositoryPath: "apps/web" });
    expect((await readState(tmp)).repositoryPath).toBe("apps/web");
    expect(await readFile(join(tmp, ".gato/state.json"), "utf8")).toContain(
      '"repositoryPath": "apps/web"',
    );
  });
});

describe("readState above a project", () => {
  const NOT_A_PROJECT = (dir: string) =>
    `No .gato/state.json in ${dir}; this is not a GatoJS project`;

  it("points at the one child folder that holds a GatoJS project", async () => {
    await writeRawState(join(tmp, "frontend"), rawState());
    await mkdir(join(tmp, "backend"));
    expect(await errorOf(readState(tmp))).toBe(
      `${NOT_A_PROJECT(tmp)}\nFound a GatoJS project in frontend/. Run the command there: cd frontend`,
    );
  });

  it("names the child folder by its own name", async () => {
    await writeRawState(join(tmp, "web-app"), rawState());
    expect(await errorOf(readState(tmp))).toBe(
      `${NOT_A_PROJECT(tmp)}\nFound a GatoJS project in web-app/. Run the command there: cd web-app`,
    );
  });

  it("adds no hint when two child folders hold a GatoJS project", async () => {
    await writeRawState(join(tmp, "frontend"), rawState());
    await writeRawState(join(tmp, "admin"), rawState());
    expect(await errorOf(readState(tmp))).toBe(NOT_A_PROJECT(tmp));
  });

  it("adds no hint for a folder that does not exist", async () => {
    const missing = join(tmp, "missing");
    expect(await errorOf(readState(missing))).toBe(NOT_A_PROJECT(missing));
  });

  it("adds no hint when no child folder holds a GatoJS project", async () => {
    await mkdir(join(tmp, "frontend/.gato"), { recursive: true });
    await mkdir(join(tmp, "backend"));
    expect(await errorOf(readState(tmp))).toBe(NOT_A_PROJECT(tmp));
  });
});
