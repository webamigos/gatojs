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

describe("the versions of the gato new release", () => {
  it("has core at 0.106.1", () => {
    expect(json("gato/modules/core.json").version).toBe("0.106.1");
  });

  it("has gato-cli at 0.48.0", () => {
    expect(json("packages/gato-cli/package.json").version).toBe("0.48.0");
  });

  it("has create-gato-app at 0.6.29 pinning gato-cli 0.48.0", () => {
    const creator = json("packages/create-gato-app/package.json");
    expect(creator.version).toBe("0.6.29");
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      "0.48.0",
    );
  });

  it("declares gatoFormat 27 in gato/gato.json and in .gato/state.json", () => {
    expect(json("gato/gato.json").gatoFormat).toBe(27);
    expect(json(".gato/state.json").gatoFormat).toBe(27);
  });

  it("records core 0.106.1 in the repository's state", () => {
    const modules = json(".gato/state.json").modules as Record<
      string,
      { version: string }
    >;
    expect(modules.core.version).toBe("0.106.1");
  });

  it("leaves the unrelated modules on their versions", () => {
    expect(json("gato/modules/jobs.json").version).toBe("0.15.16");
    expect(json("gato/modules/legal.json").version).toBe("0.3.3");
    expect(json("gato/modules/mail-ses.json").version).toBe("0.1.1");
  });
});
