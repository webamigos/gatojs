// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const read = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const sectionOf = (content: string, headingPattern: RegExp): string => {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex((line) => headingPattern.test(line));
  if (start === -1) {
    return "";
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^## /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
};

const mailRow = (content: string): string =>
  content.split(/\r?\n/).find((line) => line.startsWith("| Mail |")) ?? "";

describe("the Send an email section of the gato-new-module skill", () => {
  const skill = read(".agents/skills/gato-new-module/SKILL.md");
  const section = sectionOf(skill, /^## (\d+\. )?Send an email\s*$/);

  it("has a Send an email heading with a body", () => {
    expect(section.trim().length).toBeGreaterThan(0);
  });

  it.each([
    "defineEmail",
    "sendEmail",
    "captureMail",
    "src/features/<x>/emails/",
    "sensitive",
    "LocalizedMessages",
    "organizationId",
    "locale",
  ])("names %s", (literal) => {
    expect(section).toContain(literal);
  });

  it("mentions nodemailer only in a sentence that says never", () => {
    const offending = skill
      .split(/\r?\n/)
      .filter((line) => /nodemailer/i.test(line))
      .filter((line) => !/never/i.test(line));
    expect(offending).toEqual([]);
  });

  it("tells the reader never to import nodemailer", () => {
    expect(section).toMatch(/never[^\n]*nodemailer/i);
  });

  it("has a pitfall line saying a project template under src/app/emails/ is not required any more", () => {
    expect(skill).toMatch(/src\/app\/emails\/[^\n]*not required/i);
  });
});

describe("the gato-new-module skill, extended for mail stage 2", () => {
  const skill = read(".agents/skills/gato-new-module/SKILL.md");

  it.each([
    "@/shared/lib/mail/layout",
    "organizationId",
    'delivery: "direct"',
    "idempotencyKey",
    "attachments",
    "captureMail",
  ])("names %s", (literal) => {
    expect(skill).toContain(literal);
  });
});

describe("the gato-extend skill, extended for mail stage 2", () => {
  const skill = read(".agents/skills/gato-extend/SKILL.md");

  it.each(["overrideEmail", "modules.<key>.emails", "branding.email"])(
    "names %s",
    (literal) => {
      expect(skill).toContain(literal);
    },
  );
});

const CORE_OWNERS = [
  "app",
  "core",
  "auth",
  "organizations",
  "users",
  "account",
  "dashboard",
  "devtools",
];

describe("the Email templates section of EXTENSION_POINTS.md", () => {
  const section = sectionOf(
    read("EXTENSION_POINTS.md"),
    /^## Email templates\s*$/,
  );

  const rows = section.split(/\r?\n/).flatMap((line) => {
    const match = /^\| `([^`]+)` \| ([^|]+) \|/.exec(line);
    return match
      ? [{ key: match[1] ?? "", owner: match[2]?.trim() ?? "" }]
      : [];
  });

  it("lists exactly the known templates of the core, whatever other modules add", () => {
    const coreKeys = rows
      .filter(
        ({ key, owner }) =>
          CORE_OWNERS.includes(owner) ||
          CORE_OWNERS.includes(key.split(".")[0] ?? ""),
      )
      .map(({ key }) => key);
    expect(coreKeys).toEqual([
      "auth.email-verification",
      "auth.magic-link",
      "auth.password-reset",
      "auth.two-factor-changed",
      "organizations.invitation",
      "users.impersonation-notice",
      "users.welcome",
      "users.welcome-sign-in",
    ]);
  });

  it.skipIf(!fs.existsSync(path.join(repoRoot, "src/features/webhooks")))(
    "lists the disabled endpoint template when the webhooks module is installed",
    () => {
      expect(rows).toContainEqual({
        key: "webhooks.endpoint-disabled",
        owner: "webhooks",
      });
    },
  );
});

describe("the Mail row of the agent instructions", () => {
  it("cites src/shared/lib/mail and not mailer.ts in the AGENTS.md row", () => {
    const row = mailRow(read("AGENTS.md"));
    expect(row).toContain("src/shared/lib/mail");
    expect(row).not.toContain("mailer.ts");
  });

  it("links the email guide in the AGENTS.md row", () => {
    expect(mailRow(read("AGENTS.md"))).toContain(
      "https://docs.gatojs.com/guides/email",
    );
  });
});
