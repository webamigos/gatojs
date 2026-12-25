// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scriptsWithUnshippedFiles } from "../shipped-scripts";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(relative: string): string {
  return fs.readFileSync(path.join(repoRoot, relative), "utf8");
}

describe("scriptsWithUnshippedFiles", () => {
  it("names the script and its file that projects do not get", () => {
    expect(
      scriptsWithUnshippedFiles({
        scripts: { a: "tsx scripts/gato/x.ts", b: "tsx scripts/dev.ts" },
        gatoOnly: ["scripts/gato/**"],
      }),
    ).toEqual(["a: scripts/gato/x.ts"]);
  });

  it("finds a file in the second command of a script", () => {
    expect(
      scriptsWithUnshippedFiles({
        scripts: { c: "next build && node gato/y.mjs" },
        gatoOnly: ["gato/**"],
      }),
    ).toEqual(["c: gato/y.mjs"]);
  });

  it("finds a file after another file that projects get", () => {
    expect(
      scriptsWithUnshippedFiles({
        scripts: { d: "tsx scripts/dev.ts && tsx scripts/gato/x.ts" },
        gatoOnly: ["scripts/gato/**"],
      }),
    ).toEqual(["d: scripts/gato/x.ts"]);
  });

  it("names every file of a script that projects do not get", () => {
    expect(
      scriptsWithUnshippedFiles({
        scripts: { e: "node gato/y.mjs && tsx scripts/gato/x.ts" },
        gatoOnly: ["scripts/gato/**", "gato/**"],
      }),
    ).toEqual(["e: gato/y.mjs", "e: scripts/gato/x.ts"]);
  });

  it("does not take .gato/ for gato/", () => {
    expect(
      scriptsWithUnshippedFiles({
        scripts: { gato: "node .gato/bin/gato.mjs" },
        gatoOnly: ["gato/**", ".gato/state.json"],
      }),
    ).toEqual([]);
  });

  it("does not take a gato/ folder inside a shipped path for gato/", () => {
    expect(
      scriptsWithUnshippedFiles({
        scripts: { f: "tsx src/gato/x.ts" },
        gatoOnly: ["gato/**"],
      }),
    ).toEqual([]);
  });

  it("finds a file listed by its exact path", () => {
    expect(
      scriptsWithUnshippedFiles({
        scripts: { g: "node scripts/print.mjs .gato/state.json" },
        gatoOnly: ["gato/**", ".gato/state.json"],
      }),
    ).toEqual(["g: .gato/state.json"]);
  });

  it("returns nothing without scripts or without private files", () => {
    expect(
      scriptsWithUnshippedFiles({ scripts: {}, gatoOnly: ["gato/**"] }),
    ).toEqual([]);
    expect(
      scriptsWithUnshippedFiles({
        scripts: { h: "node gato/y.mjs" },
        gatoOnly: [],
      }),
    ).toEqual([]);
  });
});

describe("the scripts of package.json", () => {
  const { scripts } = JSON.parse(read("package.json")) as {
    scripts: Record<string, string>;
  };
  const { gatoOnly } = JSON.parse(read("gato/gato.json")) as {
    gatoOnly: string[];
  };

  it("run only files that projects get", () => {
    expect(scriptsWithUnshippedFiles({ scripts, gatoOnly })).toEqual([]);
  });

  it.each(["ratchet:next", "test:e2e:gato"])("have no %s", (name) => {
    expect(Object.keys(scripts)).not.toContain(name);
  });
});

describe("the callers of the removed package scripts", () => {
  it("the GatoJS workflow runs the e2e build by its file", () => {
    const workflow = read(".github/workflows/gatojs.yml");

    expect(workflow).toContain("node scripts/gato/e2e/build-app.mjs");
    expect(workflow).not.toContain("test:e2e:gato");
  });

  it.each(["gato/CLAUDE.md", "CONTRIBUTING.md"])(
    "%s names the ratchet by its file",
    (file) => {
      const text = read(file);

      expect(text).toContain("npx tsx scripts/gato/ratchet.ts");
      expect(text).not.toContain("ratchet:next");
    },
  );
});
