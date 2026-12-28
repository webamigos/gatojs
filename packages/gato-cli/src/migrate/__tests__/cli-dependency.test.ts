import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  cliVersionForUpdate,
  migrateCliDependency,
} from "../cli-dependency.js";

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

  it("adds a missing entry with a caret on the running version and keeps the other entries", () => {
    expect(
      migrateCliDependency(
        {
          name: "acme-shop",
          dependencies: { zod: "^4.3.6" },
          devDependencies: { vitest: "^4.0.0" },
        },
        "0.21.0",
      ),
    ).toEqual({
      pkg: {
        name: "acme-shop",
        dependencies: { zod: "^4.3.6" },
        devDependencies: { vitest: "^4.0.0", "gato-cli": "^0.21.0" },
      },
      changed: true,
    });
  });

  it("adds devDependencies to a package.json without them", () => {
    expect(migrateCliDependency({ name: "acme-shop" }, "0.21.0")).toEqual({
      pkg: { name: "acme-shop", devDependencies: { "gato-cli": "^0.21.0" } },
      changed: true,
    });
  });

  it.each([
    [
      "before the first later key",
      { "@types/node": "^22", vitest: "^4.0.0", yaml: "^2.0.0" },
      ["@types/node", "gato-cli", "vitest", "yaml"],
    ],
    [
      "last without a later key",
      { "@types/node": "^22", eslint: "^9.0.0" },
      ["@types/node", "eslint", "gato-cli"],
    ],
    [
      "first when every key is later",
      { vitest: "^4.0.0", yaml: "^2.0.0" },
      ["gato-cli", "vitest", "yaml"],
    ],
    [
      "between a prefix and a longer name",
      { gato: "^1.0.0", "gato-cli-extra": "^1.0.0" },
      ["gato", "gato-cli", "gato-cli-extra"],
    ],
    [
      "before the first later key of an unsorted list, which stays unsorted",
      { yaml: "^2.0.0", "@types/node": "^22", vitest: "^4.0.0" },
      ["gato-cli", "yaml", "@types/node", "vitest"],
    ],
    [
      "after an earlier unsorted pair",
      { eslint: "^9.0.0", "@types/node": "^22", vitest: "^4.0.0" },
      ["eslint", "@types/node", "gato-cli", "vitest"],
    ],
  ])("places a missing entry %s", (_name, devDependencies, keys) => {
    const { pkg } = migrateCliDependency({ devDependencies }, "0.21.0");
    expect(Object.keys(pkg.devDependencies as object)).toEqual(keys);
    expect(pkg.devDependencies).toEqual({
      ...devDependencies,
      "gato-cli": "^0.21.0",
    });
  });

  it("keeps the place of a moved range among unsorted keys", () => {
    const { pkg } = migrateCliDependency(
      {
        devDependencies: {
          yaml: "^2.0.0",
          "gato-cli": "^0.20.0",
          "@types/node": "^22",
        },
      },
      "0.21.0",
    );
    expect(Object.entries(pkg.devDependencies as object)).toEqual([
      ["yaml", "^2.0.0"],
      ["gato-cli", "^0.21.0"],
      ["@types/node", "^22"],
    ]);
  });

  it.each([["dev"], ["0.0.0-test"], ["0.21.0-beta.1"], [""]])(
    "adds a missing entry with any version when the running version %j is not plain x.y.z",
    (running) => {
      expect(migrateCliDependency({ devDependencies: {} }, running)).toEqual({
        pkg: { devDependencies: { "gato-cli": "*" } },
        changed: true,
      });
    },
  );

  it.each([["^0.20.0"], ["^0.21.0"], ["*"]])(
    "leaves gato-cli %s declared only in dependencies and adds no second entry",
    (range) => {
      expect(
        migrateCliDependency(
          {
            dependencies: { "gato-cli": range },
            devDependencies: { vitest: "^4.0.0" },
          },
          "0.21.0",
        ),
      ).toEqual({
        pkg: {
          dependencies: { "gato-cli": range },
          devDependencies: { vitest: "^4.0.0" },
        },
        changed: false,
      });
    },
  );

  it("adds no devDependencies when gato-cli is in dependencies", () => {
    expect(
      migrateCliDependency({ dependencies: { "gato-cli": "*" } }, "0.21.0"),
    ).toEqual({
      pkg: { dependencies: { "gato-cli": "*" } },
      changed: false,
    });
  });

  it("a second pass after adding the entry changes nothing", () => {
    const first = migrateCliDependency({ name: "acme-shop" }, "0.21.0");
    expect(migrateCliDependency(first.pkg, "0.21.0")).toEqual({
      pkg: { name: "acme-shop", devDependencies: { "gato-cli": "^0.21.0" } },
      changed: false,
    });
  });

  it("does not modify a package.json without the entry", () => {
    const input = { devDependencies: { vitest: "^4.0.0" } };
    migrateCliDependency(input, "0.21.0");
    expect(input).toEqual({ devDependencies: { vitest: "^4.0.0" } });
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
    ["file:../gato-cli-0.20.0.tgz"],
    ["git+https://github.com/webamigos/gatojs.git#v0.20.0"],
    ["github:webamigos/gatojs"],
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

  it.each([
    ["0.42.0", "^0.42.0"],
    ["1.0.0", "^1.0.0"],
  ])("replaces * with a caret on the running %s", (running, expected) => {
    expect(migrateCliDependency(dependency("*"), running)).toEqual({
      pkg: { devDependencies: { "gato-cli": expected } },
      changed: true,
    });
  });

  it.each([["dev"], ["0.0.0-test"], [""]])(
    "leaves * when the running version %j is not plain x.y.z",
    (running) => {
      expect(migrateCliDependency(dependency("*"), running)).toEqual({
        pkg: { devDependencies: { "gato-cli": "*" } },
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

  test.prop([versionArbitrary])(
    "a missing entry is added with a caret on the running version",
    (running) => {
      expect(migrateCliDependency({}, running)).toEqual({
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

describe("cliVersionForUpdate", () => {
  it.each([
    ["0.47.1", "0.48.0", "0.48.0"],
    ["0.47.1", "0.47.2", "0.47.2"],
    ["0.47.1", "1.0.0", "1.0.0"],
    ["0.9.0", "0.10.0", "0.10.0"],
    ["0.48.0", "0.47.1", "0.48.0"],
    ["0.10.0", "0.9.0", "0.10.0"],
    ["1.0.0", "0.48.0", "1.0.0"],
    ["0.47.1", "0.47.1", "0.47.1"],
  ])(
    "for the running %s and the target %s is %s",
    (running, target, expected) => {
      expect(
        cliVersionForUpdate(
          running,
          `{ "name": "gato-cli", "version": "${target}" }`,
        ),
      ).toBe(expected);
    },
  );

  it.each([
    ["there is no file", null],
    ["the file is empty", ""],
    ["the file is not JSON", "{ version: 0.48.0 }"],
    ["the file is a list", '["0.48.0"]'],
    ["the file is null", "null"],
    ["there is no version", '{ "name": "gato-cli" }'],
    ["the version is a number", '{ "version": 1 }'],
    ["the version is a prerelease", '{ "version": "0.48.0-beta.1" }'],
    ["the version has two parts", '{ "version": "0.48" }'],
    ["the version has a prefix", '{ "version": "v0.48.0" }'],
  ])("is the running version when %s in the target", (_name, target) => {
    expect(cliVersionForUpdate("0.47.1", target)).toBe("0.47.1");
  });

  it.each(["dev", "0.0.0-test"])(
    "stays the running version %s, which is not x.y.z",
    (running) => {
      expect(cliVersionForUpdate(running, '{ "version": "0.48.0" }')).toBe(
        running,
      );
    },
  );

  const part = fc.integer({ min: 0, max: 120 });

  test.prop([fc.tuple(part, part, part), fc.tuple(part, part, part)])(
    "is one of the two versions, and the same one when they change places",
    (first, second) => {
      const [a, b] = [first.join("."), second.join(".")];
      const chosen = cliVersionForUpdate(a, `{ "version": "${b}" }`);

      expect([a, b]).toContain(chosen);
      expect(cliVersionForUpdate(b, `{ "version": "${a}" }`)).toBe(chosen);
    },
  );
});
