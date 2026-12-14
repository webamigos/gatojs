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

describe("ADR-93", () => {
  const adrFile =
    "docs/adrs/93-modules-send-mail-through-one-core-api-that-runs-in-the-worker.md";
  const adr = read(adrFile);

  it("exists with the title and the Accepted status", () => {
    expect(adr).toMatch(
      /^# ADR-93: Modules send mail through one core API that runs in the worker/,
    );
    expect(adr).toContain("**Status:** Accepted");
  });

  it.each(["ADR-18", "ADR-64", "ADR-73"])("names %s as amended", (id) => {
    expect(adr).toMatch(new RegExp(`Amends[^\\n]*${id}`));
  });

  it("has a row in the ADR index linking the file with the status Accepted", () => {
    const row = read("docs/adrs/README.md")
      .split(/\r?\n/)
      .find((line) => line.includes("(93-modules-send-mail"));
    expect(row).toBeDefined();
    expect(row).toContain(`[93](${path.basename(adrFile)})`);
    expect(row).toContain("Accepted");
  });
});

describe("the mail API release note", () => {
  const note = read("docs/notes/2026-12-13-mail-api-release-note.md");

  it.each([
    "src/shared/lib/mailer.ts removed",
    "src/app/emails/ removed",
    "sendPasswordResetEmail",
    "sendWelcomeSetPasswordEmail",
    "sendOrganizationInvitationEmail",
    "gatoFormat 16",
    "0.64.0",
    "0.28.0",
  ])("states %s", (literal) => {
    expect(note).toContain(literal);
  });
});

describe("the mail stage 2 release note", () => {
  const note = read("docs/notes/2026-12-14-mail-stage-2-release-note.md");

  it.each([
    "module mail is queued when jobs is enabled",
    "MAIL_MAX_MESSAGE_BYTES",
    "branding.email",
    "modules.<key>.emails",
    "@/shared/lib/mail/layout",
  ])("states %s", (literal) => {
    expect(note).toContain(literal);
  });
});

describe("the versions of the mail API release", () => {
  it("has core at 0.66.0 or later", () => {
    expect(atLeast(json("gato/modules/core.json").version, "0.66.0")).toBe(
      true,
    );
  });

  it("has gato-cli at 0.29.0 or later", () => {
    expect(
      atLeast(json("packages/gato-cli/package.json").version, "0.29.0"),
    ).toBe(true);
  });

  it("has env at 0.5.0 or later", () => {
    expect(atLeast(json("packages/env/package.json").version, "0.5.0")).toBe(
      true,
    );
  });

  it("declares gatoFormat 17 or later in gato/gato.json", () => {
    expect(Number(json("gato/gato.json").gatoFormat)).toBeGreaterThanOrEqual(
      17,
    );
  });

  it("has jobs at 0.11.0 or later requiring core 0.66.0 or newer", () => {
    const jobs = json("gato/modules/jobs.json");
    expect(atLeast(jobs.version, "0.11.0")).toBe(true);
    expect(atLeast(String(jobs.requiresCore).replace(">=", ""), "0.66.0")).toBe(
      true,
    );
  });

  it("bumps storage to 0.3.0 requiring core 0.66.0 or newer", () => {
    expect(json("gato/modules/storage.json").version).toBe("0.3.0");
    expect(json("gato/modules/storage.json").requiresCore).toBe(">=0.66.0");
  });
});
