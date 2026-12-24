// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const json = (relative: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(repoRoot, relative), "utf8")) as Record<
    string,
    unknown
  >;

interface RecordedModule {
  version: string;
  manifest: { version: string; requiresCore?: string };
}

const recorded = (name: string): RecordedModule =>
  (json(".gato/state.json").modules as Record<string, RecordedModule>)[name];

describe("the versions of the user events release", () => {
  it.each([
    ["core", "0.91.0"],
    ["audit-logs", "0.13.0"],
    ["api-keys", "0.10.1"],
    ["uploads", "0.12.1"],
    ["storage", "0.3.4"],
    ["jobs", "0.15.6"],
  ])(
    "has %s at %s in its manifest and in the repository's state",
    (name, version) => {
      expect(json(`gato/modules/${name}.json`).version).toBe(version);
      expect(recorded(name).version).toBe(version);
      expect(recorded(name).manifest.version).toBe(version);
    },
  );

  it.each([
    ["audit-logs", ">=0.89.0"],
    ["api-keys", ">=0.83.0"],
    ["uploads", ">=0.81.0"],
    ["jobs", ">=0.84.0"],
  ])(
    "%s requires core %s in its manifest and in the repository's state",
    (name, range) => {
      expect(json(`gato/modules/${name}.json`).requiresCore).toBe(range);
      expect(recorded(name).manifest.requiresCore).toBe(range);
    },
  );

  it.each([
    ["storage", ">=0.66.0"],
    ["encryption", ">=0.71.0"],
    ["mail-resend", ">=0.74.0"],
    ["mail-ses", ">=0.74.0"],
    ["legal", ">=0.76.0"],
  ])(
    "%s uses nothing new from core and still requires core %s",
    (name, range) => {
      expect(json(`gato/modules/${name}.json`).requiresCore).toBe(range);
    },
  );

  it("has the other modules and @gatojs/env on their versions", () => {
    expect(json("gato/modules/encryption.json").version).toBe("0.4.0");
    expect(json("gato/modules/legal.json").version).toBe("0.3.0");
    expect(json("gato/modules/mail-resend.json").version).toBe("0.1.1");
    expect(json("gato/modules/mail-ses.json").version).toBe("0.1.1");
    expect(json("packages/env/package.json").version).toBe("0.10.0");
  });

  it("declares gatoFormat 25 in gato/gato.json and in .gato/state.json", () => {
    expect(json("gato/gato.json").gatoFormat).toBe(25);
    expect(json(".gato/state.json").gatoFormat).toBe(25);
  });

  it("has gato-cli at 0.41.0", () => {
    expect(json("packages/gato-cli/package.json").version).toBe("0.41.0");
  });

  it("has create-gato-app at 0.6.16 pinning gato-cli 0.41.0", () => {
    const creator = json("packages/create-gato-app/package.json");
    expect(creator.version).toBe("0.6.16");
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      "0.41.0",
    );
  });

  it("records the package versions and the pin in package-lock.json", () => {
    const packages = json("package-lock.json").packages as Record<
      string,
      { version: string; dependencies?: Record<string, string> }
    >;
    expect(packages["packages/env"].version).toBe("0.10.0");
    expect(packages["packages/gato-cli"].version).toBe("0.41.0");
    expect(packages["packages/create-gato-app"].version).toBe("0.6.16");
    expect(
      packages["packages/create-gato-app"].dependencies?.["gato-cli"],
    ).toBe("0.41.0");
  });

  it("bundles gato-cli 0.41.0 in .gato/bin/gato.mjs", () => {
    const bundle = fs.readFileSync(
      path.join(repoRoot, ".gato/bin/gato.mjs"),
      "utf8",
    );
    expect(bundle.includes('version: "0.41.0"')).toBe(true);
  });
});
