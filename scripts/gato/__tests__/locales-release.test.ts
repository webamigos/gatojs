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

describe("the versions of the project locales release", () => {
  it("has core at 0.109.4", () => {
    expect(json("gato/modules/core.json").version).toBe("0.109.4");
  });

  it("has legal at 0.3.3 requiring core 0.91.2 or newer", () => {
    const legal = json("gato/modules/legal.json");
    expect(legal.version).toBe("0.3.3");
    expect(legal.requiresCore).toBe(">=0.91.2");
  });

  it("has gato-cli at 0.51.0", () => {
    expect(json("packages/gato-cli/package.json").version).toBe("0.51.0");
  });

  it("has create-gato-app at 0.6.32 pinning gato-cli 0.51.0", () => {
    const creator = json("packages/create-gato-app/package.json");
    expect(creator.version).toBe("0.6.32");
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      "0.51.0",
    );
  });

  it("declares gatoFormat 28 in gato/gato.json and in .gato/state.json", () => {
    expect(json("gato/gato.json").gatoFormat).toBe(28);
    expect(json(".gato/state.json").gatoFormat).toBe(28);
  });

  it("keeps the repository's own state on locales pl, en with pl as the default", () => {
    const state = json(".gato/state.json");
    expect(state.locales).toEqual(["pl", "en"]);
    expect(state.defaultLocale).toBe("pl");
  });

  it("records core 0.109.4 and legal 0.3.3 in the repository's state", () => {
    const modules = json(".gato/state.json").modules as Record<
      string,
      { version: string }
    >;
    expect(modules.core.version).toBe("0.109.4");
    expect(modules.legal.version).toBe("0.3.3");
  });
});
