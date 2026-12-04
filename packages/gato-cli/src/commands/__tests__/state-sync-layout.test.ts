import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { stateSync } from "../state-sync.js";

const fixturesDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../__tests__/fixtures",
);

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

const OWN_GATO_STATE = {
  gatoVersion: "1.9.0",
  gatoRepo: "https://github.com/webamigos/gatojs.git",
  gatoFormat: 13,
  project: { name: "Gato Project", slug: "gato-project" },
  locales: ["pl", "en"],
  modules: {},
  projectModules: {},
  ejected: { "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-23" } },
};

let dir: string;

beforeEach(async () => {
  dir = join(await makeTempDir("gato-state-sync-layout-"), "gato-source");
  await cp(join(fixturesDir, "gato-source"), dir, { recursive: true });
});

afterEach(async () => {
  await removeTempDirs();
});

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(dir, path), "utf8")) as Record<
    string,
    unknown
  >;
}

async function putOwnGatoState(): Promise<void> {
  await mkdir(join(dir, ".gato"), { recursive: true });
  await writeFile(
    join(dir, ".gato/state.json"),
    `${JSON.stringify(OWN_GATO_STATE, null, 2)}\n`,
  );
}

describe("stateSync writes the checkout's own state to .gato/state.json", () => {
  it("rewrites .gato/state.json with the gato keys from gato/gato.json", async () => {
    await putOwnGatoState();
    expect(await stateSync(dir)).toEqual({ changed: true });
    const state = await readJson(".gato/state.json");
    expect(Object.keys(state)).toEqual(GATO_STATE_KEYS);
    expect(state.gatoVersion).toBe("2.0.0");
    expect(state.gatoRepo).toBe("https://github.com/webamigos/gatojs.git");
    expect(state.gatoFormat).toBe(13);
    expect(Object.keys(state.modules as object)).toEqual([
      "audit-logs",
      "core",
    ]);
  });

  it("keeps the ejected entries of .gato/state.json", async () => {
    await putOwnGatoState();
    await stateSync(dir);
    expect((await readJson(".gato/state.json")).ejected).toEqual({
      "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-23" },
    });
  });

  it("writes no .wa/kit.json when the checkout has .gato/state.json", async () => {
    await putOwnGatoState();
    await stateSync(dir);
    expect(existsSync(join(dir, ".wa/kit.json"))).toBe(false);
  });

  it("reports changed false and leaves .gato/state.json byte for byte on a second run", async () => {
    await putOwnGatoState();
    await stateSync(dir);
    const before = await readFile(join(dir, ".gato/state.json"), "utf8");
    expect(await stateSync(dir)).toEqual({ changed: false });
    expect(await readFile(join(dir, ".gato/state.json"), "utf8")).toBe(before);
  });

  it("writes .gato/state.json and no .wa/kit.json when the checkout has neither", async () => {
    await rm(join(dir, ".gato"), { recursive: true, force: true });
    await stateSync(dir);
    expect((await readJson(".gato/state.json")).gatoVersion).toBe("2.0.0");
    expect(existsSync(join(dir, ".wa/kit.json"))).toBe(false);
  });
});
