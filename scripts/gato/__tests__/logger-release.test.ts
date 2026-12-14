// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const read = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const json = (relative: string): Record<string, unknown> =>
  JSON.parse(read(relative)) as Record<string, unknown>;

const atLeast = (version: unknown, minimum: string): boolean => {
  const actual = String(version).split(".").map(Number);
  const lower = minimum.split(".").map(Number);
  for (let index = 0; index < lower.length; index += 1) {
    if (actual[index] !== lower[index]) {
      return actual[index] > lower[index];
    }
  }
  return true;
};

describe("the logger release note", () => {
  const note = read("docs/notes/2026-12-14-logger-dx-release-note.md");

  it.each([
    "LOG_FORMAT",
    "LOG_LEVEL",
    "log-sink.ts",
    "defineLogSink",
    "logging.redactKeys",
    "JSON to stdout",
    "gato update",
    "gatoFormat 18",
    "0.68.0",
    "0.31.0",
  ])("states %s", (literal) => {
    expect(note).toContain(literal);
  });
});

describe("the versions of the logger release", () => {
  it("has core at 0.68.0 or later", () => {
    expect(atLeast(json("gato/modules/core.json").version, "0.68.0")).toBe(
      true,
    );
  });

  it("has observability at 0.2.0 or later", () => {
    expect(
      atLeast(json("packages/observability/package.json").version, "0.2.0"),
    ).toBe(true);
  });

  it("has env at 0.6.0 or later", () => {
    expect(atLeast(json("packages/env/package.json").version, "0.6.0")).toBe(
      true,
    );
  });

  it("has jobs at 0.12.0 or later requiring core 0.68.0 or newer", () => {
    const jobs = json("gato/modules/jobs.json");
    expect(atLeast(jobs.version, "0.12.0")).toBe(true);
    expect(atLeast(String(jobs.requiresCore).replace(">=", ""), "0.68.0")).toBe(
      true,
    );
    expect(String(jobs.requiresCore)).toMatch(/^>=\d+\.\d+\.\d+$/);
  });

  it("has gato-cli at 0.31.0 or later", () => {
    expect(
      atLeast(json("packages/gato-cli/package.json").version, "0.31.0"),
    ).toBe(true);
  });

  it("has create-gato-app at 0.4.15 or later pinning the gato-cli of the workspace", () => {
    const creator = json("packages/create-gato-app/package.json");
    const cli = json("packages/gato-cli/package.json");
    expect(atLeast(creator.version, "0.4.15")).toBe(true);
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      cli.version,
    );
  });

  it("declares gatoFormat 18 in gato/gato.json and in .gato/state.json", () => {
    expect(json("gato/gato.json").gatoFormat).toBe(18);
    expect(json(".gato/state.json").gatoFormat).toBe(18);
  });
});

describe("ADR-96", () => {
  const adrFile =
    "docs/adrs/96-logs-go-to-stdout-are-redacted-once-and-modules-add-sinks.md";
  const adr = read(adrFile);

  it("exists with the Accepted status", () => {
    expect(adr).toMatch(/^# ADR-96: /);
    expect(adr).toContain("**Status:** Accepted");
  });

  it("has a row in the ADR index linking the file with the status Accepted", () => {
    const row = read("docs/adrs/README.md")
      .split(/\r?\n/)
      .find((line) => line.includes("(96-logs-go-to-stdout"));
    expect(row).toBeDefined();
    expect(row).toContain(`[96](${path.basename(adrFile)})`);
    expect(row).toContain("Accepted");
  });
});

describe("ADRs about dropped log entries", () => {
  const adrDirectory = path.join(repoRoot, "docs/adrs");
  const staleClaims = [
    "would vanish",
    "writes nowhere",
    "goes nowhere",
    "still drops `logger` entries",
    "reach neither the console nor an export",
    "does not read it and does not filter by level",
    "so the warning would be invisible",
  ];
  const adrFiles = fs
    .readdirSync(adrDirectory)
    .filter((name) => /^\d+-.*\.md$/.test(name));

  it("reads the ADR directory", () => {
    expect(adrFiles.length).toBeGreaterThan(90);
  });

  it.each(adrFiles.filter((name) => !name.startsWith("15-")))(
    "%s does not say production without an endpoint drops log entries",
    (name) => {
      const text = read(`docs/adrs/${name}`);
      for (const claim of staleClaims) {
        expect(text).not.toContain(claim);
      }
    },
  );

  describe("ADR-15", () => {
    const name = adrFiles.find((file) => file.startsWith("15-")) ?? "";
    const text = read(`docs/adrs/${name}`);

    it("is partly superseded by ADR-96", () => {
      expect(text).toMatch(/\*\*Status:\*\*[^\n]*partly superseded by ADR-96/i);
    });

    it("keeps stale claims only under a heading that says superseded", () => {
      const lines = text.split(/\r?\n/);
      let insideSuperseded = false;
      for (const line of lines) {
        if (/^## /.test(line)) {
          insideSuperseded = /superseded/i.test(line);
        }
        if (!insideSuperseded) {
          for (const claim of staleClaims) {
            expect(line).not.toContain(claim);
          }
        }
      }
    });
  });
});
