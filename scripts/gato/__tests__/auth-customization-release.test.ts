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
  it("has core at 0.107.0", () => {
    expect(json("gato/modules/core.json").version).toBe("0.107.0");
  });

  it("has legal at 0.3.3 requiring core 0.91.2 or newer", () => {
    const legal = json("gato/modules/legal.json");
    expect(legal.version).toBe("0.3.3");
    expect(legal.requiresCore).toBe(">=0.91.2");
  });

  it("has @gatojs/env at 0.11.1", () => {
    expect(json("packages/env/package.json").version).toBe("0.11.1");
  });

  it("has gato-cli at 0.49.0", () => {
    expect(json("packages/gato-cli/package.json").version).toBe("0.49.0");
  });

  it("has create-gato-app at 0.6.30 pinning gato-cli 0.49.0", () => {
    const creator = json("packages/create-gato-app/package.json");
    expect(creator.version).toBe("0.6.30");
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      "0.49.0",
    );
  });

  it("declares gatoFormat 28 in gato/gato.json and in .gato/state.json", () => {
    expect(json("gato/gato.json").gatoFormat).toBe(28);
    expect(json(".gato/state.json").gatoFormat).toBe(28);
  });

  it("records core 0.107.0 and legal 0.3.3 in the repository's state", () => {
    const modules = moduleVersions();
    expect(modules.core.version).toBe("0.107.0");
    expect(modules.legal.version).toBe("0.3.3");
  });

  it("leaves the unrelated modules on their versions", () => {
    expect(json("gato/modules/api-keys.json").version).toBe("0.10.6");
    expect(json("gato/modules/uploads.json").version).toBe("0.14.3");
    expect(json("gato/modules/audit-logs.json").version).toBe("0.15.0");
    expect(json("gato/modules/jobs.json").version).toBe("0.15.16");
  });
});
