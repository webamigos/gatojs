import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { modules } from "@/modules.data.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { moduleRequirementProblems } from "../module-requirements";

const manifestsDir = path.resolve(import.meta.dirname, "../../../gato/modules");

const registry: readonly ModuleDef[] = modules;

const manifests = readdirSync(manifestsDir)
  .filter((file) => file.endsWith(".json"))
  .map(
    (file) =>
      JSON.parse(readFileSync(path.join(manifestsDir, file), "utf8")) as {
        name: string;
        requires: string[];
      },
  );

describe("moduleRequirementProblems", () => {
  it("equal lists give no problem", () => {
    expect(
      moduleRequirementProblems(
        [
          { key: "a", requires: ["b", "c"] },
          { key: "b", requires: [] },
        ],
        [
          { name: "a", requires: ["b", "c"] },
          { name: "b", requires: [] },
        ],
      ),
    ).toEqual([]);
  });

  it("a module without requires equals a manifest with an empty list", () => {
    expect(
      moduleRequirementProblems([{ key: "a" }], [{ name: "a", requires: [] }]),
    ).toEqual([]);
  });

  it("a requirement only in module.ts is reported", () => {
    expect(
      moduleRequirementProblems(
        [{ key: "a", requires: ["b"] }],
        [{ name: "a", requires: [] }],
      ),
    ).toEqual(["a: module.ts requires b, gato/modules/a.json does not"]);
  });

  it("a requirement only in the manifest is reported", () => {
    expect(
      moduleRequirementProblems(
        [{ key: "a" }],
        [{ name: "a", requires: ["b"] }],
      ),
    ).toEqual(["a: gato/modules/a.json requires b, module.ts does not"]);
  });

  it("lists of the same length with different modules are reported in both directions", () => {
    expect(
      moduleRequirementProblems(
        [{ key: "a", requires: ["b"] }],
        [{ name: "a", requires: ["c"] }],
      ),
    ).toEqual([
      "a: module.ts requires b, gato/modules/a.json does not",
      "a: gato/modules/a.json requires c, module.ts does not",
    ]);
  });

  it("every missing requirement of every module is reported, in the order of the modules", () => {
    expect(
      moduleRequirementProblems(
        [{ key: "z", requires: ["b", "c"] }, { key: "a" }],
        [
          { name: "a", requires: ["d", "e"] },
          { name: "z", requires: [] },
        ],
      ),
    ).toEqual([
      "z: module.ts requires b, gato/modules/z.json does not",
      "z: module.ts requires c, gato/modules/z.json does not",
      "a: gato/modules/a.json requires d, module.ts does not",
      "a: gato/modules/a.json requires e, module.ts does not",
    ]);
  });

  it("a core feature without a manifest and the core manifest without a module are fine", () => {
    expect(
      moduleRequirementProblems(
        [{ key: "account" }],
        [{ name: "core", requires: [] }],
      ),
    ).toEqual([]);
  });
});

describe("requires in module.ts and in gato/modules", () => {
  it("every manifest except core has a module in the registry", () => {
    const keys = registry.map((moduleDef) => moduleDef.key);
    expect(
      manifests.map(({ name }) => name).filter((name) => !keys.includes(name)),
    ).toEqual(["core"]);
  });

  it("the uploads manifest requires storage", () => {
    expect(manifests.find(({ name }) => name === "uploads")?.requires).toEqual([
      "storage",
    ]);
  });

  it("the shipped lists are the same", () => {
    expect(moduleRequirementProblems(registry, manifests)).toEqual([]);
  });
});
