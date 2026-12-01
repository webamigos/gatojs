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
});
