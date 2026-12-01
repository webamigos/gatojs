import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import {
  parseStateFile,
  projectLayout,
  readKitState,
  writeKitState,
} from "../kit-state.js";
import type { KitState } from "../schema.js";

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
  "modules",
  "projectModules",
  "ejected",
];

const LEGACY_STATE_KEYS = [
  "kitVersion",
  "kitRepo",
  "kitFormat",
  "project",
  "locales",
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

const STATE_3_0_0: KitState = {
  kitVersion: "3.0.0",
  kitRepo: "https://example.com/written.git",
  kitFormat: 13,
  project: { name: "Written", slug: "written" },
  locales: ["pl", "en"],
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

describe("projectLayout", () => {
  it("is gato with only .gato/state.json", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    expect(projectLayout(tmp)).toBe("gato");
  });

  it("is wa with only .wa/kit.json", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    expect(projectLayout(tmp)).toBe("wa");
  });

  it("is gato with both .gato/state.json and .wa/kit.json", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    expect(projectLayout(tmp)).toBe("gato");
  });

  it("is wa with .wa/kit.json and a .gato/ directory holding only phase", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(join(tmp, ".gato/phase"), "implement\n");
    expect(projectLayout(tmp)).toBe("wa");
  });

  it("is wa with neither state file", () => {
    expect(projectLayout(tmp)).toBe("wa");
  });
});

describe("readKitState in the gato layout", () => {
  it("maps the gato keys of .gato/state.json to the in-memory state", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    expect(await readKitState(tmp)).toEqual({
      kitVersion: "2.0.0",
      kitRepo: "https://github.com/webamigos/gatojs.git",
      kitFormat: 13,
      project: { name: "Acme", slug: "acme" },
      locales: ["pl"],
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
    const state = await readKitState(tmp);
    expect(state.kitVersion).toBe("2.0.0");
    expect(state.kitRepo).toBe("https://github.com/webamigos/gatojs.git");
    expect(state.project).toEqual({ name: "Acme", slug: "acme" });
  });

  it("still reads .wa/kit.json when .gato/ holds only phase", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(join(tmp, ".gato/phase"), "implement\n");
    const state = await readKitState(tmp);
    expect(state.kitVersion).toBe("1.0.0");
    expect(state.kitFormat).toBe(12);
  });

  it("rejects gatoFormat 14 with the update gato-cli message", async () => {
    await putJson(".gato/state.json", { ...GATO_STATE_2_0_0, gatoFormat: 14 });
    await expect(readKitState(tmp)).rejects.toHaveProperty(
      "message",
      "This project uses kit format 14; update gato-cli (npm i -D gato-cli@latest) or run: npx gato-cli@latest update <version>",
    );
  });

  it("rejects a .gato/state.json holding null with a ZodError", async () => {
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(join(tmp, ".gato/state.json"), "null\n");
    const error: unknown = await readKitState(tmp).catch((caught) => caught);
    expect(error).toBeInstanceOf(ZodError);
    expect(error).toHaveProperty("name", "ZodError");
  });

  it("parseStateFile of null in the gato layout throws a ZodError", () => {
    let error: unknown = null;
    try {
      parseStateFile("null", "gato");
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ZodError);
    expect(error).toHaveProperty("name", "ZodError");
  });

  it("rejects a .gato/state.json without gatoVersion", async () => {
    await putJson(".gato/state.json", {
      gatoRepo: "https://github.com/webamigos/gatojs.git",
      gatoFormat: 13,
      modules: {},
    });
    await expect(readKitState(tmp)).rejects.toBeInstanceOf(Error);
  });
});

describe("writeKitState writes back to the layout it reads", () => {
  it("writes .gato/state.json with the gato keys in order when the project has it", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    await writeKitState(tmp, STATE_3_0_0);
    const written = await readJson(".gato/state.json");
    expect(Object.keys(written)).toEqual(GATO_STATE_KEYS);
    expect(written).toEqual({
      gatoVersion: "3.0.0",
      gatoRepo: "https://example.com/written.git",
      gatoFormat: 13,
      project: { name: "Written", slug: "written" },
      locales: ["pl", "en"],
      modules: {},
      projectModules: {},
      ejected: {},
    });
    expect(existsSync(join(tmp, ".wa/kit.json"))).toBe(false);
  });

  it("ends .gato/state.json with a newline and two-space indentation", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    await writeKitState(tmp, STATE_3_0_0);
    const raw = await readFile(join(tmp, ".gato/state.json"), "utf8");
    expect(raw.startsWith('{\n  "gatoVersion": "3.0.0",\n')).toBe(true);
    expect(raw.endsWith("}\n")).toBe(true);
  });

  it("writes .wa/kit.json with the kit keys when the project has only it", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await writeKitState(tmp, STATE_3_0_0);
    const written = await readJson(".wa/kit.json");
    expect(Object.keys(written)).toEqual(LEGACY_STATE_KEYS);
    expect(written.kitVersion).toBe("3.0.0");
    expect(written.kitRepo).toBe("https://example.com/written.git");
    expect(existsSync(join(tmp, ".gato/state.json"))).toBe(false);
  });

  it("writes .gato/state.json and leaves .wa/kit.json byte for byte when both exist", async () => {
    await putJson(".wa/kit.json", LEGACY_STATE_1_0_0);
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    const legacyBefore = await readFile(join(tmp, ".wa/kit.json"), "utf8");
    await writeKitState(tmp, STATE_3_0_0);
    expect((await readJson(".gato/state.json")).gatoVersion).toBe("3.0.0");
    expect(await readFile(join(tmp, ".wa/kit.json"), "utf8")).toBe(
      legacyBefore,
    );
  });

  it("round-trips a state through .gato/state.json", async () => {
    await putJson(".gato/state.json", GATO_STATE_2_0_0);
    await writeKitState(tmp, STATE_3_0_0);
    expect(await readKitState(tmp)).toEqual(STATE_3_0_0);
  });

  it("writes .wa/kit.json, not .gato/state.json, in a directory with neither", async () => {
    await writeKitState(tmp, STATE_3_0_0);
    expect((await readJson(".wa/kit.json")).kitVersion).toBe("3.0.0");
    expect(existsSync(join(tmp, ".gato/state.json"))).toBe(false);
  });
});
