import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { findProjectDir } from "../project-dir.js";
import { readState, writeState } from "../state.js";
import type { GatoState } from "../schema.js";

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "gato-project-layout-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const GATO_STATE_KEYS = [
  "gatoVersion",
  "gatoRepo",
  "gatoFormat",
  "project",
  "locales",
  "defaultLocale",
  "modules",
  "projectModules",
  "ejected",
];

const GATO_STATE_2_0_0 = {
  gatoVersion: "2.0.0",
  gatoRepo: "https://github.com/webamigos/gatojs.git",
  gatoFormat: 13,
  project: { name: "Acme", slug: "acme" },
  locales: ["pl"],
  modules: {},
  projectModules: {},
  ejected: { "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-23" } },
};

const LEGACY_STATE_1_0_0 = {
  kitVersion: "1.0.0",
  kitRepo: "https://example.com/legacy.git",
  kitFormat: 12,
  project: { name: "Legacy", slug: "legacy" },
  locales: ["pl", "en"],
  modules: {},
  projectModules: {},
  ejected: {},
};

const STATE_3_0_0: GatoState = {
  kitVersion: "3.0.0",
  kitRepo: "https://example.com/written.git",
  kitFormat: 13,
  project: { name: "Written", slug: "written" },
  locales: ["pl", "en"],
  defaultLocale: "pl",
  modules: {},
  projectModules: {},
  ejected: {},
};

async function putJson(path: string, value: unknown): Promise<void> {
  await mkdir(join(tmp, path, ".."), { recursive: true });
  await writeFile(join(tmp, path), `${JSON.stringify(value, null, 2)}\n`);
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(tmp, path), "utf8")) as Record<
    string,
    unknown
  >;
}

const LEGACY_LAYOUT_MESSAGE =
  "This project uses the .wa/ layout of GatoJS 0.59 or older. Migrate it: npx gato-cli@latest update <version>";

describe("readState reads only .gato/state.json", () => {
  it("stops a project with only .wa/kit.json with the migrate message", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await expect(readState(tmp)).rejects.toHaveProperty(
      "message",
      LEGACY_LAYOUT_MESSAGE,
    );
  });

  it("stops a project with .wa/kit.json and a .gato/ directory holding only phase", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(join(tmp, ".gato/phase"), "implement\n");
    await expect(readState(tmp)).rejects.toHaveProperty(
      "message",
      LEGACY_LAYOUT_MESSAGE,
    );
  });

  it("names .gato/state.json when neither state file exists", async () => {
    await expect(readState(tmp)).rejects.toHaveProperty(
      "message",
      `No .gato/state.json in ${tmp}; this is not a GatoJS project`,
    );
  });

  it("rejects gatoFormat 12 at .gato/state.json", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 12 });
    await expect(readState(tmp)).rejects.toHaveProperty(
      "message",
      "This project uses GatoJS format 12; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
  });

  it("reads gatoFormat 13 at .gato/state.json unchanged", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    expect((await readState(tmp)).kitFormat).toBe(13);
  });

  it("reads gatoFormat 14 at .gato/state.json", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 14 });
    expect((await readState(tmp)).kitFormat).toBe(14);
  });

  it("reads gatoFormat 16 at .gato/state.json", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 16 });
    expect((await readState(tmp)).kitFormat).toBe(16);
  });

  it("reads gatoFormat 17 at .gato/state.json", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 17 });
    expect((await readState(tmp)).kitFormat).toBe(17);
  });

  it("reads gatoFormat 19 at .gato/state.json", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 19 });
    expect((await readState(tmp)).kitFormat).toBe(19);
  });

  it("rejects gatoFormat 28 at .gato/state.json", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 28 });
    await expect(readState(tmp)).rejects.toHaveProperty(
      "message",
      "This project uses GatoJS format 28; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
  });

  it("rejects gatoFormat 1 at .gato/state.json", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 1 });
    await expect(readState(tmp)).rejects.toHaveProperty(
      "message",
      "This project uses GatoJS format 1; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
  });
});

describe("findProjectDir in the .wa/ layout", () => {
  it("stays in a .wa/ project that lies inside another project", async () => {
    await putJson("outer/.gato/state.json", {});
    await putJson("outer/old/.wa/kit.json", {});
    expect(findProjectDir(join(tmp, "outer/old"))).toBe(join(tmp, "outer/old"));
  });
});

describe("readState in the gato layout", () => {
  it("maps the gato keys of .gato/state.json to the in-memory state", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    expect(await readState(tmp)).toEqual({
      kitVersion: "2.0.0",
      kitRepo: "https://github.com/webamigos/gatojs.git",
      kitFormat: 13,
      project: { name: "Acme", slug: "acme" },
      locales: ["pl"],
      defaultLocale: "pl",
      modules: {},
      projectModules: {},
      ejected: {
        "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-23" },
      },
    });
  });

  it("reads .gato/state.json, not .wa/kit.json, when both exist", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    const state = await readState(tmp);
    expect(state.kitVersion).toBe("2.0.0");
    expect(state.kitRepo).toBe("https://github.com/webamigos/gatojs.git");
    expect(state.project).toEqual({ name: "Acme", slug: "acme" });
  });

  it("rejects gatoFormat 28 with the update gato-cli message", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 28 });
    await expect(readState(tmp)).rejects.toHaveProperty(
      "message",
      "This project uses GatoJS format 28; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
  });

  it("rejects a .gato/state.json holding null with a ZodError", async () => {
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(join(tmp, ".gato/state.json"), "null\n");
    const error: unknown = await readState(tmp).catch((caught) => caught);
    expect(error).toBeInstanceOf(ZodError);
    expect(error).toHaveProperty("name", "ZodError");
  });

  it("rejects a .gato/state.json without gatoVersion", async () => {
    await putJson(".gato/state.json", {
      gatoRepo: "https://github.com/webamigos/gatojs.git",
      gatoFormat: 13,
      modules: {},
    });
    await expect(readState(tmp)).rejects.toBeInstanceOf(Error);
  });
});

describe("writeState writes only .gato/state.json", () => {
  it("writes .gato/state.json with the gato keys in order when the project has it", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    await writeState(tmp, STATE_3_0_0);
    const written = await readJson(".gato/state.json");
    expect(Object.keys(written)).toEqual(GATO_STATE_KEYS);
    expect(written).toEqual({
      gatoVersion: "3.0.0",
      gatoRepo: "https://example.com/written.git",
      gatoFormat: 13,
      project: { name: "Written", slug: "written" },
      locales: ["pl", "en"],
      defaultLocale: "pl",
      modules: {},
      projectModules: {},
      ejected: {},
    });
    expect(existsSync(join(tmp, ".wa/kit.json"))).toBe(false);
  });

  it("ends .gato/state.json with a newline and two-space indentation", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    await writeState(tmp, STATE_3_0_0);
    const raw = await readFile(join(tmp, ".gato/state.json"), "utf8");
    expect(raw.startsWith('{\n  "gatoVersion": "3.0.0",\n')).toBe(true);
    expect(raw.endsWith("}\n")).toBe(true);
  });

  it("writes .gato/state.json and leaves .wa/kit.json byte for byte when the project has only it", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    const legacyBefore = await readFile(join(tmp, ".wa/kit.json"), "utf8");
    await writeState(tmp, STATE_3_0_0);
    expect(Object.keys(await readJson(".gato/state.json"))).toEqual(
      GATO_STATE_KEYS,
    );
    expect(await readFile(join(tmp, ".wa/kit.json"), "utf8")).toBe(
      legacyBefore,
    );
  });

  it("writes .gato/state.json and leaves .wa/kit.json byte for byte when both exist", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    const legacyBefore = await readFile(join(tmp, ".wa/kit.json"), "utf8");
    await writeState(tmp, STATE_3_0_0);
    expect((await readJson(".gato/state.json")).gatoVersion).toBe("3.0.0");
    expect(await readFile(join(tmp, ".wa/kit.json"), "utf8")).toBe(
      legacyBefore,
    );
  });

  it("round-trips a state through .gato/state.json", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    await writeState(tmp, STATE_3_0_0);
    expect(await readState(tmp)).toEqual(STATE_3_0_0);
  });

  it("writes .gato/state.json, not .wa/kit.json, in a directory with neither", async () => {
    await writeState(tmp, STATE_3_0_0);
    expect((await readJson(".gato/state.json")).gatoVersion).toBe("3.0.0");
    expect(existsSync(join(tmp, ".wa/kit.json"))).toBe(false);
  });
});
