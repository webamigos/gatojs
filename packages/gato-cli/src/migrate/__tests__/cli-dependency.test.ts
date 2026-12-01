import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { migrateCliDependency } from "../cli-dependency.js";

describe("migrateCliDependency (M4)", () => {
  it("raises a range that excludes the running version to a caret on it", () => {
    expect(
      migrateCliDependency(
        {
          name: "acme-shop",
          devDependencies: { "gato-cli": "^0.20.0", vitest: "^4.0.0" },
        },
        "0.21.0",
      ),
    ).toEqual({
      pkg: {
        name: "acme-shop",
        devDependencies: { "gato-cli": "^0.21.0", vitest: "^4.0.0" },
      },
      changed: true,
    });
  });

  it("leaves a range that already includes the running version", () => {
    expect(
      migrateCliDependency(
        { devDependencies: { "gato-cli": "^0.21.0" } },
        "0.21.0",
      ),
    ).toEqual({
      pkg: { devDependencies: { "gato-cli": "^0.21.0" } },
      changed: false,
    });
  });

  it("leaves a caret range that includes a later patch of the running version", () => {
    expect(
      migrateCliDependency(
        { devDependencies: { "gato-cli": "^0.21.0" } },
        "0.21.3",
      ),
    ).toEqual({
      pkg: { devDependencies: { "gato-cli": "^0.21.0" } },
      changed: false,
    });
  });

  it("raises an exact older pin", () => {
    expect(
      migrateCliDependency(
        { devDependencies: { "gato-cli": "0.20.0" } },
        "0.21.0",
      ),
    ).toEqual({
      pkg: { devDependencies: { "gato-cli": "^0.21.0" } },
      changed: true,
    });
  });

  it("does not add an absent entry", () => {
    expect(
      migrateCliDependency({ devDependencies: { vitest: "^4.0.0" } }, "0.21.0"),
    ).toEqual({
      pkg: { devDependencies: { vitest: "^4.0.0" } },
      changed: false,
    });
  });

  it("does not add devDependencies to a package.json without them", () => {
    expect(migrateCliDependency({ name: "acme-shop" }, "0.21.0")).toEqual({
      pkg: { name: "acme-shop" },
      changed: false,
    });
  });

  it("a second pass changes nothing", () => {
    const first = migrateCliDependency(
      { devDependencies: { "gato-cli": "^0.20.0" } },
      "0.21.0",
    );
    expect(migrateCliDependency(first.pkg, "0.21.0")).toEqual({
      pkg: { devDependencies: { "gato-cli": "^0.21.0" } },
      changed: false,
    });
  });

  it("does not modify the package.json it was given", () => {
    const input = { devDependencies: { "gato-cli": "^0.20.0" } };
    migrateCliDependency(input, "0.21.0");
    expect(input).toEqual({ devDependencies: { "gato-cli": "^0.20.0" } });
  });
  const dependency = (range: string) => ({
    devDependencies: { "gato-cli": range },
  });

  it.each([
    ["^1.2.0", "1.9.0"],
    ["^0.0.3", "0.0.3"],
    ["~0.21.0", "0.21.5"],
    ["^1.2.0", "1.3.0"],
    ["0.21.0", "0.21.0"],
    ["=0.21.0", "0.21.0"],
  ])("leaves %s unchanged when it includes %s", (range, running) => {
    expect(migrateCliDependency(dependency(range), running)).toEqual({
      pkg: { devDependencies: { "gato-cli": range } },
      changed: false,
    });
  });

  it.each([
    ["^1.2.0", "2.0.0", "^2.0.0"],
    ["^0.0.3", "0.0.4", "^0.0.4"],
    ["~1.2.0", "1.3.0", "^1.3.0"],
    ["^0.21.5", "0.21.3", "^0.21.3"],
    ["0.21.0", "0.21.1", "^0.21.1"],
    ["^0.20.0", "0.21.10", "^0.21.10"],
    ["^10.0.0", "11.0.0", "^11.0.0"],
    [" ^0.20.0", "0.21.0", "^0.21.0"],
  ])("raises %s to a caret on %s", (range, running, expected) => {
    expect(migrateCliDependency(dependency(range), running)).toEqual({
      pkg: { devDependencies: { "gato-cli": expected } },
      changed: true,
    });
  });

  it.each([
    [">=0.20.0"],
    ["^0.19.0 || ^0.20.0"],
    ["latest"],
    ["workspace:*"],
    ["*"],
  ])("leaves the range %s it cannot parse unchanged", (range) => {
    expect(migrateCliDependency(dependency(range), "0.21.0")).toEqual({
      pkg: { devDependencies: { "gato-cli": range } },
      changed: false,
    });
  });

  it.each([
    ["^0.21.0-beta.1", "0.21.0"],
    ["=0.21.0-beta.1", "0.21.0"],
    ["", "0.21.0"],
  ])(
    "leaves the range %j whose version is not plain x.y.z unchanged",
    (range, running) => {
      expect(migrateCliDependency(dependency(range), running)).toEqual({
        pkg: { devDependencies: { "gato-cli": range } },
        changed: false,
      });
    },
  );

  it.each([[" 0.21.0"], ["0.21.0 "], ["0.21.0-beta.1"], ["0.21.0+sha.1"]])(
    "leaves the entry unchanged when the running version %j is not plain x.y.z",
    (running) => {
      expect(migrateCliDependency(dependency("^0.20.0"), running)).toEqual({
        pkg: { devDependencies: { "gato-cli": "^0.20.0" } },
        changed: false,
      });
    },
  );

  it("leaves the entry unchanged when the running version is not a version", () => {
    expect(migrateCliDependency(dependency("^0.20.0"), "dev")).toEqual({
      pkg: { devDependencies: { "gato-cli": "^0.20.0" } },
      changed: false,
    });
  });

  const part = fc.integer({ min: 0, max: 120 });
  const versionArbitrary = fc
    .tuple(part, part, part)
    .map(([major, minor, patch]) => `${major}.${minor}.${patch}`);

  test.prop([
    fc.constantFrom("^", "~", "=", ""),
    versionArbitrary,
    versionArbitrary,
  ])("a second pass changes nothing", (operator, rangeVersion, running) => {
    const first = migrateCliDependency(
      dependency(`${operator}${rangeVersion}`),
      running,
    );
    expect(migrateCliDependency(first.pkg, running)).toEqual({
      pkg: first.pkg,
      changed: false,
    });
  });

  const aboveRangeArbitrary = fc
    .tuple(fc.constantFrom("^", "~", "=", ""), part, part, part, part, part)
    .map(([operator, major, minor, patch, bump, newPatch]) => {
      const rangeVersion = `${major}.${minor}.${patch}`;
      const running = {
        "^":
          major === 0
            ? `0.${minor + 1 + bump}.${newPatch}`
            : `${major + 1 + bump}.0.${newPatch}`,
        "~": `${major}.${minor + 1 + bump}.${newPatch}`,
        "=": `${major}.${minor}.${patch + 1 + bump}`,
        "": `${major}.${minor}.${patch + 1 + bump}`,
      }[operator];
      return { range: `${operator}${rangeVersion}`, running };
    });

  test.prop([aboveRangeArbitrary])(
    "a running version above the range raises it to a caret on that version",
    ({ range, running }) => {
      expect(migrateCliDependency(dependency(range), running)).toEqual({
        pkg: { devDependencies: { "gato-cli": `^${running}` } },
        changed: true,
      });
    },
  );

  test.prop([versionArbitrary])("^x.y.z includes x.y.z", (version) => {
    expect(migrateCliDependency(dependency(`^${version}`), version)).toEqual({
      pkg: { devDependencies: { "gato-cli": `^${version}` } },
      changed: false,
    });
  });
});
