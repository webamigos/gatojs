// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findMissingEmailMessageKeys } from "../../../scripts/lib/architecture/email-message-keys";
import { projectLocales } from "../../../scripts/lib/architecture/project-locales";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const { locales } = projectLocales(repoRoot);

const PASSWORD_RESET_SOURCE = `export const passwordResetEmail = defineEmail({
  id: "auth.password-reset",
  subject: ({ t }) => t("subject"),
  render: ({ t }) => <p>{t("intro")}</p>,
});
`;

const NOTICE_SOURCE = `export const impersonationNoticeEmail = defineEmail({
  id: "users.impersonation-notice",
  subject: ({ props, t }) => t(\`subject-\${props.actor}\`),
  render: () => <p>body</p>,
});
`;

const passwordResetFile = {
  path: "password-reset.tsx",
  source: PASSWORD_RESET_SOURCE,
  id: "auth.password-reset",
};

const noticeFile = {
  path: "impersonation-notice.tsx",
  source: NOTICE_SOURCE,
  id: "users.impersonation-notice",
};

describe("findMissingEmailMessageKeys", () => {
  it("reports a key missing in the second locale only", () => {
    const messages = {
      en: {
        auth: {
          emails: {
            "password-reset": { subject: "Reset", intro: "Hello" },
          },
        },
      },
      pl: {
        auth: { emails: { "password-reset": { subject: "Zresetuj" } } },
      },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [passwordResetFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "password-reset.tsx: missing pl message auth.emails.password-reset.intro",
    ]);
  });

  it("reports a key missing in the first locale only", () => {
    const messages = {
      en: {
        auth: { emails: { "password-reset": { subject: "Reset" } } },
      },
      pl: {
        auth: {
          emails: {
            "password-reset": { subject: "Zresetuj", intro: "Cześć" },
          },
        },
      },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [passwordResetFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "password-reset.tsx: missing en message auth.emails.password-reset.intro",
    ]);
  });

  it("returns no problems when every key exists in every locale", () => {
    const messages = {
      en: {
        auth: {
          emails: {
            "password-reset": { subject: "Reset", intro: "Hello" },
          },
        },
      },
      pl: {
        auth: {
          emails: {
            "password-reset": { subject: "Zresetuj", intro: "Cześć" },
          },
        },
      },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [passwordResetFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([]);
  });

  it("accepts a template literal key when a key starts with its static prefix", () => {
    const messages = {
      en: {
        users: {
          emails: {
            "impersonation-notice": { "subject-administrator": "Signed in" },
          },
        },
      },
      pl: {
        users: {
          emails: {
            "impersonation-notice": { "subject-administrator": "Zalogowano" },
          },
        },
      },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [noticeFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([]);
  });

  it("reports a template literal key with no key under its prefix in a locale", () => {
    const messages = {
      en: {
        users: {
          emails: {
            "impersonation-notice": { "subject-administrator": "Signed in" },
          },
        },
      },
      pl: {
        users: {
          emails: {
            "impersonation-notice": { "actor-administrator": "administrator" },
          },
        },
      },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [noticeFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "impersonation-notice.tsx: missing pl message users.emails.impersonation-notice.subject-*",
    ]);
  });

  it("ignores a call whose argument is not a literal", () => {
    const source = `export const weekly = defineEmail({
  id: "auth.password-reset",
  subject: ({ t, props }) => t(props.key),
  render: () => <p>body</p>,
});
`;

    expect(
      findMissingEmailMessageKeys({
        files: [{ path: "weekly.tsx", source, id: "auth.password-reset" }],
        messages: { en: {}, pl: {} },
        locales: ["en", "pl"],
      }),
    ).toEqual([]);
  });

  it("reports a single-quoted key missing in a locale", () => {
    const messages = {
      en: { auth: { emails: { "password-reset": { intro: "Hello" } } } },
      pl: { auth: { emails: { "password-reset": {} } } },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [
          {
            path: "password-reset.tsx",
            source: `const r = ({ t }) => t('intro');\n`,
            id: "auth.password-reset",
          },
        ],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "password-reset.tsx: missing pl message auth.emails.password-reset.intro",
    ]);
  });

  it("reports a backtick key without a placeholder missing in a locale", () => {
    const messages = {
      en: { auth: { emails: { "password-reset": { subject: "Reset" } } } },
      pl: { auth: { emails: { "password-reset": {} } } },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [
          {
            path: "password-reset.tsx",
            source: "const s = ({ t }) => t(`subject`);\n",
            id: "auth.password-reset",
          },
        ],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "password-reset.tsx: missing pl message auth.emails.password-reset.subject",
    ]);
  });

  it("reports every key missing when a locale has no messages entry", () => {
    const messages = {
      en: {
        auth: {
          emails: {
            "password-reset": { subject: "Reset", intro: "Hello" },
          },
        },
      },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [passwordResetFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "password-reset.tsx: missing pl message auth.emails.password-reset.subject",
      "password-reset.tsx: missing pl message auth.emails.password-reset.intro",
    ]);
  });

  it("reports a template literal key when the locale has no group for the email", () => {
    const messages = {
      en: {
        users: {
          emails: {
            "impersonation-notice": { "subject-administrator": "Signed in" },
          },
        },
      },
      pl: { users: { emails: {} } },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [noticeFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "impersonation-notice.tsx: missing pl message users.emails.impersonation-notice.subject-*",
    ]);
  });

  it("reports a template literal key when the locale group for the email is null", () => {
    const messages = {
      en: {
        users: {
          emails: {
            "impersonation-notice": { "subject-administrator": "Signed in" },
          },
        },
      },
      pl: { users: { emails: { "impersonation-notice": null } } },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [noticeFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "impersonation-notice.tsx: missing pl message users.emails.impersonation-notice.subject-*",
    ]);
  });

  it("reports every key missing when the locale group for the email is null", () => {
    const messages = {
      en: {
        auth: {
          emails: {
            "password-reset": { subject: "Reset", intro: "Hello" },
          },
        },
      },
      pl: { auth: { emails: { "password-reset": null } } },
    };

    expect(
      findMissingEmailMessageKeys({
        files: [passwordResetFile],
        messages,
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "password-reset.tsx: missing pl message auth.emails.password-reset.subject",
      "password-reset.tsx: missing pl message auth.emails.password-reset.intro",
    ]);
  });

  it("reports a key missing when the module has no messages at all", () => {
    expect(
      findMissingEmailMessageKeys({
        files: [
          {
            path: "password-reset.tsx",
            source: `const s = ({ t }) => t("subject");\n`,
            id: "auth.password-reset",
          },
        ],
        messages: { en: {} },
        locales: ["en"],
      }),
    ).toEqual([
      "password-reset.tsx: missing en message auth.emails.password-reset.subject",
    ]);
  });
});

function emailFilesIn(directory: string): string[] {
  const absolute = path.join(repoRoot, directory);
  if (!fs.existsSync(absolute)) {
    return [];
  }
  return fs
    .readdirSync(absolute)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `${directory}/${name}`);
}

function readJson(relative: string): Record<string, unknown> {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>)
    : {};
}

function repositoryMessages(locale: string): Record<string, unknown> {
  const features = fs.readdirSync(path.join(repoRoot, "src/features"));
  return {
    ...readJson(`src/app/messages/${locale}.json`),
    ...Object.fromEntries(
      features.map((feature) => [
        feature,
        readJson(`src/features/${feature}/i18n/${locale}.json`),
      ]),
    ),
  };
}

describe("repository email templates", () => {
  it("use only message keys that exist in every locale", () => {
    const features = fs.readdirSync(path.join(repoRoot, "src/features"));
    const paths = [
      ...emailFilesIn("src/shared/lib/mail/emails"),
      ...features.flatMap((feature) =>
        emailFilesIn(`src/features/${feature}/emails`),
      ),
    ];
    const files = paths.flatMap((relative) => {
      const source = fs.readFileSync(path.join(repoRoot, relative), "utf8");
      const id = /\bid:\s*"([^"]+)"/.exec(source)?.[1];
      return id === undefined ? [] : [{ path: relative, source, id }];
    });

    const webhooksEmails = features.includes("webhooks")
      ? ["webhooks.endpoint-disabled"]
      : [];
    expect(files.map((file) => file.id).sort()).toEqual([
      "auth.email-verification",
      "auth.magic-link",
      "auth.password-reset",
      "auth.two-factor-changed",
      "organizations.invitation",
      "users.impersonation-notice",
      "users.welcome",
      "users.welcome-sign-in",
      ...webhooksEmails,
    ]);
    expect(
      findMissingEmailMessageKeys({
        files,
        messages: Object.fromEntries(
          locales.map((locale) => [locale, repositoryMessages(locale)]),
        ),
        locales,
      }),
    ).toEqual([]);
  });
});
