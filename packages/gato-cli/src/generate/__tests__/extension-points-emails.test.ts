import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import {
  CATALOG_KINDS,
  parseExtensionPointsFile,
  readExtensionPoints,
  renderExtensionPointsMarkdown,
  renderExtensionPointsTs,
} from "../extension-points.js";
import type { ExtensionPointCatalog } from "../extension-points.js";
import { generate } from "../index.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

afterEach(async () => {
  await removeTempDirs();
});

const EMPTY: ExtensionPointCatalog = {
  modules: [],
  navItems: [],
  slots: [],
  components: [],
  events: [],
  commands: [],
  authPaths: [],
  permissions: [],
  jobs: [],
  schedules: [],
  mail: [],
  emails: [],
  devtoolsTabs: [],
  mcpTools: [],
};

const PASSWORD_RESET = {
  key: "auth.password-reset",
  module: "auth",
  stability: "stable" as const,
  description: "Password reset email",
};

const WELCOME = {
  key: "users.welcome",
  module: "users",
  stability: "stable" as const,
  description: "Welcome email",
};

const EMAIL_SENTENCE =
  "Replace under `modules.<module>.emails` in `src/gato.config.ts` with `overrideEmail`.";

async function project(files: Record<string, unknown>): Promise<string> {
  const dir = await makeTempDir("gato-extension-points-emails-");
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), JSON.stringify(content));
  }
  return dir;
}

describe("the emails catalog kind: catalog constants", () => {
  it("lists emails between mail and devtoolsTabs", () => {
    const at = CATALOG_KINDS.indexOf("emails");
    expect(CATALOG_KINDS[at - 1]).toBe("mail");
    expect(CATALOG_KINDS[at + 1]).toBe("devtoolsTabs");
  });
});

describe("the emails catalog kind: reading", () => {
  it("reads the emails block of a feature file into the emails list owned by that feature", async () => {
    const dir = await project({
      "src/features/auth/extension-points.json": {
        emails: {
          "auth.password-reset": {
            stability: "stable",
            description: "Password reset email",
          },
        },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "auth", hasModuleTs: false },
    ]);
    expect(catalog.emails).toEqual([PASSWORD_RESET]);
    expect(catalog.mail).toEqual([]);
    expect(catalog.components).toEqual([]);
  });

  it("merges emails of several features and sorts them by key", async () => {
    const dir = await project({
      "src/features/users/extension-points.json": {
        emails: {
          "users.welcome": {
            stability: "stable",
            description: "Welcome email",
          },
        },
      },
      "src/features/auth/extension-points.json": {
        emails: {
          "auth.password-reset": {
            stability: "stable",
            description: "Password reset email",
          },
        },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "users", hasModuleTs: false },
      { name: "auth", hasModuleTs: false },
    ]);
    expect(catalog.emails).toEqual([PASSWORD_RESET, WELCOME]);
  });

  it("a feature file without an emails block adds no emails row", async () => {
    const dir = await project({
      "src/features/auth/extension-points.json": {
        mail: {
          "auth.sends": { stability: "stable", description: "Sends" },
        },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "auth", hasModuleTs: false },
    ]);
    expect(catalog.emails).toEqual([]);
    expect(catalog.mail).toHaveLength(1);
  });

  it("rejects an emails entry without a description, naming the path", async () => {
    const dir = await project({
      "src/features/auth/extension-points.json": {
        emails: { "auth.password-reset": { stability: "stable" } },
      },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "auth", hasModuleTs: false }]),
    ).rejects.toThrow(
      /^src\/features\/auth\/extension-points\.json: emails\.auth\.password-reset\.description: /,
    );
  });

  it("rejects an emails entry with a stability other than stable or experimental", async () => {
    const dir = await project({
      "src/features/auth/extension-points.json": {
        emails: {
          "auth.password-reset": { stability: "beta", description: "x" },
        },
      },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "auth", hasModuleTs: false }]),
    ).rejects.toThrow(
      'src/features/auth/extension-points.json: emails.auth.password-reset.stability: expected "stable" or "experimental"',
    );
  });

  it("rejects an emails description with a pipe", async () => {
    const dir = await project({
      "src/features/auth/extension-points.json": {
        emails: {
          "auth.password-reset": { stability: "stable", description: "a|b" },
        },
      },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "auth", hasModuleTs: false }]),
    ).rejects.toThrow(
      'src/features/auth/extension-points.json: emails.auth.password-reset.description: must not contain "|"',
    );
  });

  it("rejects an emails entry with an unknown field", async () => {
    const dir = await project({
      "src/features/auth/extension-points.json": {
        emails: {
          "auth.password-reset": {
            stability: "stable",
            description: "x",
            replace: true,
          },
        },
      },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "auth", hasModuleTs: false }]),
    ).rejects.toThrow(/emails\.auth\.password-reset: /);
  });
});

describe("the emails catalog kind: parseExtensionPointsFile", () => {
  test.prop([
    fc.uniqueArray(fc.stringMatching(/^[a-z]{1,8}\.[a-z]{1,8}$/), {
      minLength: 1,
      maxLength: 6,
    }),
    fc.stringMatching(/^[a-z]{1,8}$/),
  ])(
    "every emails key becomes exactly one emails row owned by the file owner and no other kind gets a row",
    (keys, owner) => {
      const emails = Object.fromEntries(
        keys.map((key) => [key, { stability: "stable", description: "d" }]),
      );
      const parsed = parseExtensionPointsFile(
        "f.json",
        JSON.stringify({ emails }),
        owner,
      );
      expect(parsed.emails?.map((row) => row.key)).toEqual(Object.keys(emails));
      expect(parsed.emails?.every((row) => row.module === owner)).toBe(true);
      expect(parsed.mail).toEqual([]);
      expect(parsed.components).toEqual([]);
      expect(parsed.devtoolsTabs).toEqual([]);
    },
  );
});

describe("the emails catalog kind: EXTENSION_POINTS.md", () => {
  it("renders the Email templates section with its sentence and the row", () => {
    const lines = renderExtensionPointsMarkdown({
      ...EMPTY,
      emails: [PASSWORD_RESET],
    }).split("\n");
    const at = lines.indexOf("## Email templates");
    expect(at).toBeGreaterThan(-1);
    expect(lines.slice(at, at + 8)).toEqual([
      "## Email templates",
      "",
      EMAIL_SENTENCE,
      "",
      "| Key | Module | Label | Description |",
      "| --- | --- | --- | --- |",
      "| `auth.password-reset` | auth | stable | Password reset email |",
      "",
    ]);
  });

  it("orders the headings Email templates, Messages, Locales, Dev console tabs, MCP tools", () => {
    const headings = renderExtensionPointsMarkdown({
      ...EMPTY,
      emails: [PASSWORD_RESET],
    })
      .split("\n")
      .filter((line) => line.startsWith("## "));
    expect(headings.slice(-5)).toEqual([
      "## Email templates",
      "## Messages",
      "## Locales",
      "## Dev console tabs",
      "## MCP tools",
    ]);
  });

  it("renders _None._ under Email templates when no module declares a template", () => {
    const lines = renderExtensionPointsMarkdown(EMPTY).split("\n");
    const at = lines.indexOf("## Email templates");
    expect(lines.slice(at, at + 5)).toEqual([
      "## Email templates",
      "",
      EMAIL_SENTENCE,
      "",
      "_None._",
    ]);
  });

  it("keeps email rows out of the Mail section and mail rows out of Email templates", () => {
    const lines = renderExtensionPointsMarkdown({
      ...EMPTY,
      mail: [
        {
          key: "mail.send",
          module: "app",
          stability: "stable",
          description: "Send",
        },
      ],
      emails: [PASSWORD_RESET],
    }).split("\n");
    const mailAt = lines.indexOf("## Mail");
    const emailsAt = lines.indexOf("## Email templates");
    const tabsAt = lines.indexOf("## Dev console tabs");
    const mailSection = lines.slice(mailAt, emailsAt);
    const emailsSection = lines.slice(emailsAt, tabsAt);
    expect(
      mailSection.some((line) => line.includes("auth.password-reset")),
    ).toBe(false);
    expect(mailSection.some((line) => line.includes("mail.send"))).toBe(true);
    expect(emailsSection.some((line) => line.includes("mail.send"))).toBe(
      false,
    );
    expect(
      emailsSection.some((line) => line.includes("auth.password-reset")),
    ).toBe(true);
  });
});

describe("the emails catalog kind: src/extension-points.generated.ts", () => {
  it("renders the emails list after mail and before devtoolsTabs, and the EmailTemplateId union", () => {
    const ts = renderExtensionPointsTs({
      ...EMPTY,
      emails: [PASSWORD_RESET],
    }).split("\n");
    const at = ts.indexOf("  emails: [");
    expect(ts[at - 1]).toBe("  mail: [],");
    expect(ts[at + 1]).toBe(
      '    { key: "auth.password-reset", module: "auth", stability: "stable", description: "Password reset email" },',
    );
    expect(ts[at + 2]).toBe("  ],");
    expect(ts[at + 3]).toBe("  devtoolsTabs: [],");
    expect(ts).toContain(
      'export type EmailTemplateId = "auth.password-reset";',
    );
  });

  it("joins several template ids into one EmailTemplateId union", () => {
    const ts = renderExtensionPointsTs({
      ...EMPTY,
      emails: [PASSWORD_RESET, WELCOME],
    });
    expect(ts).toContain(
      'export type EmailTemplateId = "auth.password-reset" | "users.welcome";',
    );
  });

  it("renders EmailTemplateId as never and an empty list when no template is declared", () => {
    const ts = renderExtensionPointsTs(EMPTY).split("\n");
    expect(ts).toContain("  emails: [],");
    expect(ts).toContain("export type EmailTemplateId = never;");
  });

  it("does not put an email row into the mail list or the MailPoint union", () => {
    const ts = renderExtensionPointsTs({
      ...EMPTY,
      emails: [PASSWORD_RESET],
    }).split("\n");
    expect(ts).toContain("  mail: [],");
    expect(ts).toContain("export type MailPoint = never;");
  });
});

describe("the emails catalog kind: gato generate", () => {
  async function copyMinimal(): Promise<string> {
    const dir = join(await makeTempDir("gato-generate-emails-"), "minimal");
    await cp(join(fixturesDir, "minimal"), dir, { recursive: true });
    return dir;
  }

  it("a module with an emails block gets a row in EXTENSION_POINTS.md and a member of EmailTemplateId", async () => {
    const dir = await copyMinimal();
    await writeFile(
      join(dir, "src/features/demo/extension-points.json"),
      JSON.stringify({
        emails: {
          "demo.receipt": { stability: "stable", description: "Receipt" },
        },
      }),
    );
    await generate(dir);
    const markdown = (
      await readFile(join(dir, "EXTENSION_POINTS.md"), "utf8")
    ).split("\n");
    const at = markdown.indexOf("## Email templates");
    expect(markdown[at + 6]).toBe(
      "| `demo.receipt` | demo | stable | Receipt |",
    );
    expect(
      await readFile(join(dir, "src/extension-points.generated.ts"), "utf8"),
    ).toContain('export type EmailTemplateId = "demo.receipt";');
  });

  it("a second generate changes nothing", async () => {
    const dir = await copyMinimal();
    await writeFile(
      join(dir, "src/features/demo/extension-points.json"),
      JSON.stringify({
        emails: {
          "demo.receipt": { stability: "stable", description: "Receipt" },
        },
      }),
    );
    await generate(dir);
    expect((await generate(dir)).changed).toEqual([]);
  });
});

describe("the generated TS union type names", () => {
  it("declares every union under its name", () => {
    const ts = renderExtensionPointsTs(EMPTY).split("\n");
    expect(ts).toContain("export type ModuleKey = never;");
    expect(ts).toContain("export type NavItemId = never;");
    expect(ts).toContain("export type SlotId = never;");
    expect(ts).toContain("export type ComponentHandle = never;");
    expect(ts).toContain("export type EventName = never;");
    expect(ts).toContain("export type CommandKey = never;");
    expect(ts).toContain("export type PermissionKey = never;");
    expect(ts).toContain("export type JobName = never;");
    expect(ts).toContain("export type ScheduleId = never;");
    expect(ts).toContain("export type MailPoint = never;");
    expect(ts).toContain("export type EmailTemplateId = never;");
    expect(ts.filter((line) => line.startsWith("export type "))).toHaveLength(
      12,
    );
  });
});
