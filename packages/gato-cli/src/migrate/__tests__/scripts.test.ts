import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { migratePackageScripts } from "../scripts.js";

const defaultScripts = {
  dev: "next dev",
  wa: "node .wa/bin/wa.mjs",
  postinstall: "node .wa/bin/wa.mjs skills link && prisma generate",
  verify: "npm run lint && npm run typecheck && npm run wa -- doctor --files",
};

describe("migratePackageScripts (M3)", () => {
  it("rewrites the three default scripts and keeps the rest of package.json", () => {
    const result = migratePackageScripts({
      name: "acme-shop",
      version: "0.1.0",
      scripts: defaultScripts,
      dependencies: { next: "^16.0.0" },
    });
    expect(result).toEqual({
      pkg: {
        name: "acme-shop",
        version: "0.1.0",
        scripts: {
          dev: "next dev",
          gato: "node .gato/bin/gato.mjs",
          postinstall: "node .gato/bin/gato.mjs skills link && prisma generate",
          verify:
            "npm run lint && npm run typecheck && npm run gato -- doctor --files",
        },
        dependencies: { next: "^16.0.0" },
      },
      changed: true,
    });
  });

  it("rewrites a project script that calls npm run wa --", () => {
    const { pkg } = migratePackageScripts({
      scripts: { db: "npm run wa -- generate && prisma migrate dev" },
    });
    expect(pkg).toEqual({
      scripts: { db: "npm run gato -- generate && prisma migrate dev" },
    });
  });

  it("rewrites npm run --silent wa --", () => {
    const { pkg } = migratePackageScripts({
      scripts: { x: "npm run --silent wa -- doctor --files" },
    });
    expect(pkg).toEqual({
      scripts: { x: "npm run --silent gato -- doctor --files" },
    });
  });

  it("rewrites every occurrence in one script value", () => {
    const { pkg } = migratePackageScripts({
      scripts: {
        both: "npm run wa -- generate && npm run wa -- doctor --files && node .wa/bin/wa.mjs skills link && node .wa/bin/wa.mjs list",
      },
    });
    expect(pkg).toEqual({
      scripts: {
        both: "npm run gato -- generate && npm run gato -- doctor --files && node .gato/bin/gato.mjs skills link && node .gato/bin/gato.mjs list",
      },
    });
  });

  it.each([
    ["swap", "swap wa"],
    ["waffle", "npm run waffle -- build"],
    ["echo", "echo wa"],
    ["path", "node tools/wa.mjs"],
    ["wax", "node .wax/bin/wa.mjs"],
  ])(
    "leaves the %s script with wa inside another word unchanged",
    (key, value) => {
      const result = migratePackageScripts({ scripts: { [key]: value } });
      expect(result).toEqual({
        pkg: { scripts: { [key]: value } },
        changed: false,
      });
    },
  );

  it("does not rename a script whose name only contains wa", () => {
    const result = migratePackageScripts({
      scripts: { swa: "echo 1", wax: "echo 2", "wa:dev": "echo 3" },
    });
    expect(result).toEqual({
      pkg: { scripts: { swa: "echo 1", wax: "echo 2", "wa:dev": "echo 3" } },
      changed: false,
    });
  });

  it("renames a wa script with a custom value", () => {
    const { pkg } = migratePackageScripts({ scripts: { wa: "echo custom" } });
    expect(pkg).toEqual({ scripts: { gato: "echo custom" } });
  });

  it("stops when a different gato script already exists next to a wa script", () => {
    expect(() =>
      migratePackageScripts({
        scripts: { wa: "node .wa/bin/wa.mjs", gato: "echo hi" },
      }),
    ).toThrow(
      new Error(
        'package.json already has a "gato" script; rename it and run update again',
      ),
    );
  });

  it("drops the wa script when the gato script already has the migrated value", () => {
    const result = migratePackageScripts({
      scripts: { wa: "node .wa/bin/wa.mjs", gato: "node .gato/bin/gato.mjs" },
    });
    expect(result).toEqual({
      pkg: { scripts: { gato: "node .gato/bin/gato.mjs" } },
      changed: true,
    });
  });

  it("drops the wa script when a gato script with the migrated value comes first", () => {
    const result = migratePackageScripts({
      scripts: { gato: "node .gato/bin/gato.mjs", wa: "node .wa/bin/wa.mjs" },
    });
    expect(result).toEqual({
      pkg: { scripts: { gato: "node .gato/bin/gato.mjs" } },
      changed: true,
    });
  });

  it("rewrites npm run wa at the end of a value", () => {
    expect(migratePackageScripts({ scripts: { x: "npm run wa" } })).toEqual({
      pkg: { scripts: { x: "npm run gato" } },
      changed: true,
    });
  });

  it("rewrites a bare .wa/bin/wa.mjs path", () => {
    expect(
      migratePackageScripts({ scripts: { x: ".wa/bin/wa.mjs generate" } }),
    ).toEqual({
      pkg: { scripts: { x: ".gato/bin/gato.mjs generate" } },
      changed: true,
    });
  });

  it("keeps a non-string script value next to a wa script", () => {
    expect(
      migratePackageScripts({ scripts: { n: 1, wa: "node .wa/bin/wa.mjs" } }),
    ).toEqual({
      pkg: { scripts: { n: 1, gato: "node .gato/bin/gato.mjs" } },
      changed: true,
    });
  });

  it("keeps an existing gato script when there is no wa script", () => {
    const result = migratePackageScripts({ scripts: { gato: "echo hi" } });
    expect(result).toEqual({
      pkg: { scripts: { gato: "echo hi" } },
      changed: false,
    });
  });

  it("returns a package.json without scripts unchanged", () => {
    expect(migratePackageScripts({ name: "acme-shop" })).toEqual({
      pkg: { name: "acme-shop" },
      changed: false,
    });
  });

  it("a second pass changes nothing", () => {
    const first = migratePackageScripts({ scripts: defaultScripts });
    const second = migratePackageScripts(first.pkg);
    expect(second).toEqual({ pkg: first.pkg, changed: false });
  });

  it("does not modify the package.json it was given", () => {
    const input = { scripts: { ...defaultScripts } };
    migratePackageScripts(input);
    expect(input).toEqual({ scripts: defaultScripts });
  });

  const fragment = fc.constantFrom(
    "node .wa/bin/wa.mjs",
    "npm run wa --",
    "npm run --silent wa --",
    "npm run gato --",
    "swap wa",
    " && ",
    " generate",
    "prisma generate",
  );
  const scriptValue = fc
    .array(fc.oneof(fragment, fc.string({ maxLength: 8 })), { maxLength: 5 })
    .map((parts) => parts.join(""));
  const scriptsArbitrary = fc.dictionary(
    fc
      .oneof(
        fc.constantFrom("wa", "dev", "postinstall", "verify", "db", "swap"),
        fc.string({ maxLength: 6 }),
      )
      .filter((key) => key !== "gato" && key !== "__proto__"),
    scriptValue,
    { maxKeys: 6 },
  );

  test.prop([scriptsArbitrary])("a second pass changes nothing", (scripts) => {
    const first = migratePackageScripts({ scripts });
    const second = migratePackageScripts(first.pkg);
    expect(second.changed).toBe(false);
    expect(second.pkg).toEqual(first.pkg);
  });
});
