import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { moduleManifestSchema } from "../../manifest/schema.js";
import type { ModuleManifest } from "../../manifest/schema.js";
import { installingLines, newRequiredModules } from "../new-modules.js";

function manifest(name: string, requires: string[] = []): ModuleManifest {
  return moduleManifestSchema.parse({
    name,
    version: "0.1.0",
    description: name,
    requires,
  });
}

function newModules(installed: string[], manifests: ModuleManifest[]) {
  return newRequiredModules({ installed, manifests, version: "2.0.0" });
}

describe("newRequiredModules", () => {
  it("returns an empty list when the installed modules require nothing", () => {
    expect(newModules(["uploads"], [manifest("uploads")])).toEqual([]);
  });

  it("returns a required module that is not installed", () => {
    expect(
      newModules(
        ["uploads"],
        [manifest("uploads", ["storage"]), manifest("storage")],
      ),
    ).toEqual(["storage"]);
  });

  it("does not return a required module that is already installed", () => {
    expect(
      newModules(
        ["uploads", "storage"],
        [manifest("uploads", ["storage"]), manifest("storage")],
      ),
    ).toEqual([]);
  });

  it("follows requirements transitively and sorts the result", () => {
    expect(
      newModules(
        ["uploads"],
        [
          manifest("uploads", ["storage"]),
          manifest("storage", ["pathing"]),
          manifest("pathing"),
        ],
      ),
    ).toEqual(["pathing", "storage"]);
  });

  it("does not return a module that no installed module requires", () => {
    expect(
      newModules(
        ["uploads"],
        [
          manifest("uploads", ["storage"]),
          manifest("storage"),
          manifest("extra"),
        ],
      ),
    ).toEqual(["storage"]);
  });

  it("does not follow the requirements of a module that is not installed or required", () => {
    expect(
      newModules(
        ["uploads"],
        [manifest("uploads"), manifest("extra", ["ghost"])],
      ),
    ).toEqual([]);
  });

  it("sorts by module name with core first", () => {
    expect(
      newModules(
        ["app"],
        [
          manifest("app", ["zeta", "alpha", "core", "mid"]),
          manifest("zeta"),
          manifest("alpha"),
          manifest("core"),
          manifest("mid"),
        ],
      ),
    ).toEqual(["core", "alpha", "mid", "zeta"]);
  });

  it("lists a module required by two paths once", () => {
    expect(
      newModules(
        ["app"],
        [
          manifest("app", ["left", "right"]),
          manifest("left", ["base"]),
          manifest("right", ["base"]),
          manifest("base"),
        ],
      ),
    ).toEqual(["base", "left", "right"]);
  });

  it("terminates on a requirement cycle", () => {
    expect(
      newModules(
        ["first"],
        [manifest("first", ["second"]), manifest("second", ["first"])],
      ),
    ).toEqual(["second"]);
  });

  it("throws for a required module absent from the manifests", () => {
    expect(() =>
      newModules(["uploads"], [manifest("uploads", ["ghost"])]),
    ).toThrow(
      new Error(
        "Module uploads in GatoJS 2.0.0 requires ghost, which does not exist in that version",
      ),
    );
  });

  it("names the first absent module in sorted order", () => {
    expect(() =>
      newModules(["uploads"], [manifest("uploads", ["zghost", "aghost"])]),
    ).toThrow(
      new Error(
        "Module uploads in GatoJS 2.0.0 requires aghost, which does not exist in that version",
      ),
    );
  });

  it("names the first missing name in sorted order across installed modules regardless of input order", () => {
    const manifests = [
      manifest("zed", ["zghost"]),
      manifest("alpha", ["mghost"]),
    ];
    const message =
      "Module alpha in GatoJS 2.0.0 requires mghost, which does not exist in that version";
    expect(() => newModules(["zed", "alpha"], manifests)).toThrow(
      new Error(message),
    );
    expect(() => newModules(["alpha", "zed"], manifests)).toThrow(
      new Error(message),
    );
    expect(() =>
      newModules(["zed", "alpha"], [...manifests].reverse()),
    ).toThrow(new Error(message));
  });

  it("an installed module absent from the manifests contributes no requirements", () => {
    expect(
      newModules(
        ["gone", "uploads"],
        [manifest("uploads", ["storage"]), manifest("storage")],
      ),
    ).toEqual(["storage"]);
  });

  it("throws for an absent module required by a newly required module", () => {
    expect(() =>
      newModules(
        ["uploads"],
        [manifest("uploads", ["storage"]), manifest("storage", ["ghost"])],
      ),
    ).toThrow(
      new Error(
        "Module storage in GatoJS 2.0.0 requires ghost, which does not exist in that version",
      ),
    );
  });

  it("uses the given version in the error message", () => {
    expect(() =>
      newRequiredModules({
        installed: ["uploads"],
        manifests: [manifest("uploads", ["ghost"])],
        version: "7.3.1",
      }),
    ).toThrow(
      new Error(
        "Module uploads in GatoJS 7.3.1 requires ghost, which does not exist in that version",
      ),
    );
  });

  const POOL = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const graph = fc.record({
    requires: fc.array(fc.subarray(POOL), {
      minLength: POOL.length,
      maxLength: POOL.length,
    }),
    installed: fc.subarray(POOL, { minLength: 1 }),
  });

  function build(requires: string[][]): ModuleManifest[] {
    return POOL.map((name, index) => manifest(name, requires[index]));
  }

  test.prop([graph])("result has no installed name and no duplicates", (g) => {
    const result = newModules(g.installed, build(g.requires));
    expect(result.some((name) => g.installed.includes(name))).toBe(false);
    expect(new Set(result).size).toBe(result.length);
  });

  test.prop([graph])("result is sorted", (g) => {
    const result = newModules(g.installed, build(g.requires));
    expect(result).toEqual([...result].sort());
  });

  test.prop([graph])("installed plus result is closed under requires", (g) => {
    const manifests = build(g.requires);
    const closed = new Set([
      ...g.installed,
      ...newModules(g.installed, manifests),
    ]);
    for (const name of closed) {
      for (const required of manifests.find((m) => m.name === name)?.requires ??
        []) {
        expect(closed.has(required)).toBe(true);
      }
    }
  });

  test.prop([graph])(
    "every returned module is required by an installed or returned module",
    (g) => {
      const manifests = build(g.requires);
      const result = newModules(g.installed, manifests);
      const closed = new Set([...g.installed, ...result]);
      for (const name of result) {
        const requiredBySomeone = [...closed].some(
          (other) =>
            other !== name &&
            (manifests.find((m) => m.name === other)?.requires ?? []).includes(
              name,
            ),
        );
        expect(requiredBySomeone).toBe(true);
      }
    },
  );
});

describe("installingLines", () => {
  it("names the alphabetically first requirer whatever the manifest order", () => {
    expect(
      installingLines(
        ["storage"],
        [manifest("zeta", ["storage"]), manifest("alpha", ["storage"])],
      ),
    ).toEqual(["Installing module storage (required by alpha)"]);
    expect(
      installingLines(
        ["storage"],
        [manifest("alpha", ["storage"]), manifest("zeta", ["storage"])],
      ),
    ).toEqual(["Installing module storage (required by alpha)"]);
  });

  it("names core first when core is among the requirers", () => {
    expect(
      installingLines(
        ["storage"],
        [manifest("alpha", ["storage"]), manifest("core", ["storage"])],
      ),
    ).toEqual(["Installing module storage (required by core)"]);
  });

  it("returns one line per added module in the given order, skipping non-requirers", () => {
    expect(
      installingLines(
        ["pathing", "storage"],
        [
          manifest("uploads", ["storage"]),
          manifest("storage", ["pathing"]),
          manifest("extra"),
        ],
      ),
    ).toEqual([
      "Installing module pathing (required by storage)",
      "Installing module storage (required by uploads)",
    ]);
  });
});
