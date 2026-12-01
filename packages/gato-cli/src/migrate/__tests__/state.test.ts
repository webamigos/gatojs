import { describe, expect, it } from "vitest";
import { migrateLegacyState } from "../state.js";

const legacyState = {
  kitVersion: "0.59.0",
  kitRepo: "https://github.com/webamigos/wa-kit.git",
  kitFormat: 12,
  project: { name: "Acme Shop", slug: "acme-shop" },
  locales: ["pl", "en"],
  modules: {},
  projectModules: {},
  ejected: {},
};

const raw = (value: unknown) => JSON.stringify(value, null, 2);

describe("migrateLegacyState (M1)", () => {
  it("maps the legacy keys and rewrites the old default repository", () => {
    expect(migrateLegacyState(raw(legacyState), ".wa/kit.json")).toEqual({
      gatoVersion: "0.59.0",
      gatoRepo: "https://github.com/webamigos/gatojs.git",
      gatoFormat: 12,
      project: { name: "Acme Shop", slug: "acme-shop" },
      locales: ["pl", "en"],
      modules: {},
      projectModules: {},
      ejected: {},
    });
  });

  it("keeps a fork repository as it is", () => {
    const state = migrateLegacyState(
      raw({ ...legacyState, kitRepo: "https://example.com/fork.git" }),
      ".wa/kit.json",
    );
    expect(state.gatoRepo).toBe("https://example.com/fork.git");
  });

  it("keeps a repository that only resembles the old default", () => {
    const state = migrateLegacyState(
      raw({ ...legacyState, kitRepo: "https://github.com/webamigos/wa-kit" }),
      ".wa/kit.json",
    );
    expect(state.gatoRepo).toBe("https://github.com/webamigos/wa-kit");
  });

  it("a state without kitRepo gets the new default repository", () => {
    const state = migrateLegacyState(
      raw({ ...legacyState, kitRepo: undefined }),
      ".wa/kit.json",
    );
    expect(state.gatoRepo).toBe("https://github.com/webamigos/gatojs.git");
  });

  it("a state without kitFormat reads as format 1", () => {
    const state = migrateLegacyState(
      raw({ ...legacyState, kitFormat: undefined }),
      ".wa/kit.json",
    );
    expect(state.gatoFormat).toBe(1);
  });

  it("keeps installed modules, project modules and ejected entries", () => {
    const manifest = {
      name: "core",
      version: "0.49.0",
      description: "Core",
      requires: [],
      files: ["src/**"],
      dependencies: {},
      devDependencies: {},
      env: [],
      schemaRelations: [],
      compose: null,
      selfhostCompose: null,
      ciSteps: null,
      workspaces: [],
      scripts: {},
      verify: null,
    };
    const state = migrateLegacyState(
      raw({
        ...legacyState,
        locales: ["pl"],
        modules: {
          core: {
            version: "0.49.0",
            manifest,
            files: { "src/a.ts": "sha256-a" },
          },
        },
        ejected: {
          "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-30" },
        },
      }),
      ".wa/kit.json",
    );
    expect(state.locales).toEqual(["pl"]);
    expect(state.modules).toEqual({
      core: {
        version: "0.49.0",
        manifest,
        files: { "src/a.ts": "sha256-a" },
      },
    });
    expect(state.ejected).toEqual({
      "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-30" },
    });
  });

  it("does not keep any legacy key", () => {
    const state = migrateLegacyState(raw(legacyState), ".wa/kit.json");
    expect(Object.keys(state)).not.toContain("kitVersion");
    expect(Object.keys(state)).not.toContain("kitRepo");
    expect(Object.keys(state)).not.toContain("kitFormat");
  });

  it.each([[1], [12]])("accepts legacy format %i", (kitFormat) => {
    const state = migrateLegacyState(
      raw({ ...legacyState, kitFormat }),
      ".wa/kit.json",
    );
    expect(state.gatoFormat).toBe(kitFormat);
  });

  it("refuses format 13 at the legacy path", () => {
    expect(() =>
      migrateLegacyState(
        raw({ ...legacyState, kitFormat: 13 }),
        ".wa/kit.json",
      ),
    ).toThrow(
      new Error(
        ".wa/kit.json has format 13; only formats 1 to 12 use the .wa/ layout",
      ),
    );
  });

  it("refuses a format above 13 naming it", () => {
    expect(() =>
      migrateLegacyState(
        raw({ ...legacyState, kitFormat: 20 }),
        ".wa/kit.json",
      ),
    ).toThrow(
      new Error(
        ".wa/kit.json has format 20; only formats 1 to 12 use the .wa/ layout",
      ),
    );
  });

  it("names the file in the error for malformed JSON", () => {
    let message = "";
    try {
      migrateLegacyState("{ kitVersion: ", ".wa/kit.json");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.startsWith(".wa/kit.json:")).toBe(true);
  });

  it.each([
    ["no kitVersion", { ...legacyState, kitVersion: undefined }],
    ["kitFormat 0", { ...legacyState, kitFormat: 0 }],
    ["a string kitFormat", { ...legacyState, kitFormat: "12" }],
  ])("rejects a state with %s", (_label, value) => {
    let thrown: unknown;
    try {
      migrateLegacyState(raw(value), ".wa/kit.json");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toMatch(/^\.wa\/kit\.json:/);
  });
});
