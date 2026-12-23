// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { findGatoConfigKeyProblems } from "../../../scripts/lib/architecture/gato-config-keys";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function featureEmails(feature: string): Record<string, unknown> {
  const file = path.join(
    repoRoot,
    "src/features",
    feature,
    "extension-points.json",
  );
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
    emails?: Record<string, unknown>;
  };
  return parsed.emails ?? {};
}

describe("the core email templates in the extension point catalog", () => {
  it("auth declares auth.password-reset as stable, auth.email-verification, auth.magic-link and auth.two-factor-changed", () => {
    expect(Object.keys(featureEmails("auth")).sort()).toEqual([
      "auth.email-verification",
      "auth.magic-link",
      "auth.password-reset",
      "auth.two-factor-changed",
    ]);
    expect(featureEmails("auth")["auth.password-reset"]).toMatchObject({
      stability: "stable",
    });
  });

  it("auth declares auth.magic-link as experimental", () => {
    expect(featureEmails("auth")["auth.magic-link"]).toMatchObject({
      stability: "experimental",
    });
  });

  it("the generated catalog lists auth.magic-link owned by auth as experimental", () => {
    expect(extensionPoints.emails).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "auth.magic-link",
          module: "auth",
          stability: "experimental",
        }),
      ]),
    );
  });

  it("the generated catalog lists auth.email-verification owned by auth", () => {
    expect(extensionPoints.emails).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "auth.email-verification",
          module: "auth",
        }),
      ]),
    );
  });

  it("users declares its three templates, with users.welcome and users.impersonation-notice stable", () => {
    expect(Object.keys(featureEmails("users")).sort()).toEqual([
      "users.impersonation-notice",
      "users.welcome",
      "users.welcome-sign-in",
    ]);
    expect(featureEmails("users")["users.welcome"]).toMatchObject({
      stability: "stable",
    });
    expect(featureEmails("users")["users.impersonation-notice"]).toMatchObject({
      stability: "stable",
    });
  });

  it("organizations declares organizations.invitation as stable", () => {
    expect(Object.keys(featureEmails("organizations"))).toEqual([
      "organizations.invitation",
    ]);
    expect(
      featureEmails("organizations")["organizations.invitation"],
    ).toMatchObject({ stability: "stable" });
  });

  it("the generated catalog lists the four core templates with their owners, sorted by key", () => {
    expect(
      extensionPoints.emails.map(({ key, module, stability }) => ({
        key,
        module,
        stability,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          key: "auth.password-reset",
          module: "auth",
          stability: "stable",
        },
        {
          key: "organizations.invitation",
          module: "organizations",
          stability: "stable",
        },
        {
          key: "users.impersonation-notice",
          module: "users",
          stability: "stable",
        },
        { key: "users.welcome", module: "users", stability: "stable" },
      ]),
    );
  });

  it("EXTENSION_POINTS.md has the Email templates section with the core rows", () => {
    const markdown = fs.readFileSync(
      path.join(repoRoot, "EXTENSION_POINTS.md"),
      "utf8",
    );
    const section = markdown
      .split("\n## ")
      .find((part) => part.startsWith("Email templates"));
    expect(section).toContain(
      "Replace under `modules.<module>.emails` in `src/gato.config.ts` with `overrideEmail`.",
    );
    expect(section).toContain("| `auth.password-reset` | auth | stable |");
    expect(section).toContain("| `auth.email-verification` | auth |");
    expect(section).toContain("| `auth.magic-link` | auth | experimental |");
    expect(section).toContain(
      "| `organizations.invitation` | organizations | stable |",
    );
    expect(section).toContain(
      "| `users.impersonation-notice` | users | stable |",
    );
    expect(section).toContain("| `users.welcome` | users | stable |");
    expect(section).toContain("| `users.welcome-sign-in` | users |");
  });
});

describe("findGatoConfigKeyProblems: email templates", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  const moduleSource = (key: string) =>
    `export default { key: "${key}", nav: [], routePrefixes: [] };\n`;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "gato-config-emails-"));
    write("src/features/auth/module.ts", moduleSource("auth"));
    write("src/features/users/module.ts", moduleSource("users"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("reports an emails key that is not in the catalog", async () => {
    write(
      "src/gato.config.ts",
      'export default { modules: { users: { emails: { "users.unknown": { replace: () => import("./app/emails/x") } } } } };\n',
    );
    await expect(findGatoConfigKeyProblems(root)).resolves.toEqual([
      "modules.users.emails.users.unknown: unknown email template: users.unknown",
    ]);
  });

  it("reports a catalog template configured under another module", async () => {
    write(
      "src/gato.config.ts",
      'export default { modules: { users: { emails: { "auth.password-reset": null } } } };\n',
    );
    await expect(findGatoConfigKeyProblems(root)).resolves.toEqual([
      "modules.users.emails.auth.password-reset: email template auth.password-reset belongs to module auth",
    ]);
  });

  it("accepts auth.magic-link replaced under the auth module", async () => {
    write(
      "src/gato.config.ts",
      'export default { modules: { auth: { emails: { "auth.magic-link": { replace: () => import("./app/emails/x") } } } } };\n',
    );
    await expect(findGatoConfigKeyProblems(root)).resolves.toEqual([]);
  });

  it("accepts a catalog template under its owning module", async () => {
    write(
      "src/gato.config.ts",
      'export default { modules: { auth: { emails: { "auth.password-reset": { replace: () => import("./app/emails/x") } } } } };\n',
    );
    await expect(findGatoConfigKeyProblems(root)).resolves.toEqual([]);
  });
});
