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

const moduleVersions = (): Record<string, { version: string }> =>
  json(".gato/state.json").modules as Record<string, { version: string }>;

describe("the versions of the auth customization release", () => {
  it("has core at 0.76.7", () => {
    expect(json("gato/modules/core.json").version).toBe("0.76.7");
  });

  it("has legal at 0.3.0 requiring core 0.76.0 or newer", () => {
    const legal = json("gato/modules/legal.json");
    expect(legal.version).toBe("0.3.0");
    expect(legal.requiresCore).toBe(">=0.76.0");
  });

  it("has @gatojs/env at 0.8.0", () => {
    expect(json("packages/env/package.json").version).toBe("0.8.0");
  });

  it("has gato-cli at 0.37.0", () => {
    expect(json("packages/gato-cli/package.json").version).toBe("0.37.0");
  });

  it("has create-gato-app at 0.6.10 pinning gato-cli 0.37.0", () => {
    const creator = json("packages/create-gato-app/package.json");
    expect(creator.version).toBe("0.6.10");
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      "0.37.0",
    );
  });

  it("declares gatoFormat 22 in gato/gato.json and in .gato/state.json", () => {
    expect(json("gato/gato.json").gatoFormat).toBe(22);
    expect(json(".gato/state.json").gatoFormat).toBe(22);
  });

  it("records core 0.76.7 and legal 0.3.0 in the repository's state", () => {
    const modules = moduleVersions();
    expect(modules.core.version).toBe("0.76.7");
    expect(modules.legal.version).toBe("0.3.0");
  });

  it("leaves the unrelated modules on their versions", () => {
    expect(json("gato/modules/api-keys.json").version).toBe("0.9.0");
    expect(json("gato/modules/uploads.json").version).toBe("0.11.0");
    expect(json("gato/modules/audit-logs.json").version).toBe("0.9.1");
    expect(json("gato/modules/jobs.json").version).toBe("0.14.0");
  });
});
