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

const releaseNotePath = "docs/notes/2026-12-21-rbac-custom-roles-release.md";

const releaseNote = (): string =>
  fs.readFileSync(path.join(repoRoot, releaseNotePath), "utf8");

describe("the versions of the custom organization roles release", () => {
  it("has core at 0.100.0", () => {
    expect(json("gato/modules/core.json").version).toBe("0.100.0");
  });

  it("records core 0.100.0 in the repository's state", () => {
    expect(moduleVersions().core.version).toBe("0.100.0");
  });

  it("has gato-cli at 0.47.0", () => {
    expect(json("packages/gato-cli/package.json").version).toBe("0.47.0");
  });

  it("has create-gato-app at 0.6.25 pinning gato-cli 0.47.0", () => {
    const creator = json("packages/create-gato-app/package.json");
    expect(creator.version).toBe("0.6.25");
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      "0.47.0",
    );
  });

  it("declares gatoFormat 27 in gato/gato.json and in .gato/state.json", () => {
    expect(json("gato/gato.json").gatoFormat).toBe(27);
    expect(json(".gato/state.json").gatoFormat).toBe(27);
  });

  it("has @gatojs/env at 0.11.1", () => {
    expect(json("packages/env/package.json").version).toBe("0.11.1");
  });

  it("leaves the other modules on their versions", () => {
    expect(json("gato/modules/legal.json").version).toBe("0.3.3");
    expect(json("gato/modules/jobs.json").version).toBe("0.15.11");
    expect(json("gato/modules/api-keys.json").version).toBe("0.10.4");
    expect(json("gato/modules/uploads.json").version).toBe("0.14.1");
    expect(json("gato/modules/audit-logs.json").version).toBe("0.14.1");
    expect(json("gato/modules/mail-ses.json").version).toBe("0.1.1");
  });
});

describe("the custom organization roles release note", () => {
  it("exists", () => {
    expect(fs.existsSync(path.join(repoRoot, releaseNotePath))).toBe(true);
  });

  it("names core 0.77.0 and gato-cli 0.38.0", () => {
    expect(releaseNote()).toContain("core 0.77.0");
    expect(releaseNote()).toContain("`gato-cli` 0.38.0");
  });

  it("names create-gato-app 0.6.11", () => {
    expect(releaseNote()).toContain("`create-gato-app` 0.6.11");
  });

  it("no longer says create-gato-app is unchanged", () => {
    expect(releaseNote()).not.toContain(
      "`create-gato-app`, `@gatojs/env` and other modules are unchanged",
    );
  });

  it("lists publishing create-gato-app 0.6.11 after gato-cli 0.38.0", () => {
    expect(releaseNote()).toContain(
      "publish `gato-cli` 0.38.0, then `create-gato-app` 0.6.11",
    );
  });

  it("says gatoFormat stays 22", () => {
    expect(releaseNote()).toContain("`gatoFormat` stays 22");
  });

  it("links ADR-108", () => {
    expect(releaseNote()).toContain("ADR-108");
  });
});
