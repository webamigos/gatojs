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

describe("the versions of the mail transports release", () => {
  it("has core at 0.110.0", () => {
    expect(json("gato/modules/core.json").version).toBe("0.110.0");
  });

  it("has jobs at 0.15.16 requiring core 0.104.0 or newer", () => {
    const jobs = json("gato/modules/jobs.json");
    expect(jobs.version).toBe("0.15.16");
    expect(jobs.requiresCore).toBe(">=0.104.0");
  });

  it("has mail-ses at 0.1.1 requiring core 0.74.0 or newer", () => {
    const manifest = json("gato/modules/mail-ses.json");
    expect(manifest.version).toBe("0.1.1");
    expect(manifest.requiresCore).toBe(">=0.74.0");
  });

  it("has mail-resend at 0.1.2 requiring core 0.74.0 or newer", () => {
    const manifest = json("gato/modules/mail-resend.json");
    expect(manifest.version).toBe("0.1.2");
    expect(manifest.requiresCore).toBe(">=0.74.0");
  });

  it("has @gatojs/env at 0.11.1", () => {
    expect(json("packages/env/package.json").version).toBe("0.11.1");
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

  it("records the new module versions in the repository's state", () => {
    const modules = moduleVersions();
    expect(modules.core.version).toBe("0.110.0");
    expect(modules.jobs.version).toBe("0.15.16");
  });

  it("leaves the unrelated modules on their versions", () => {
    expect(json("gato/modules/legal.json").version).toBe("0.3.3");
  });
});
