// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  emailTemplates,
  findMissingEmailMessageKeys,
} from "../../../scripts/lib/architecture/email-message-keys";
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

const REMINDER_PATH = "src/features/billing/emails/reminder.tsx";

const REMINDER_SOURCE = `export const reminderEmail = defineEmail({
  id: "billing.reminder",
  subject: ({ t }) => t("subject"),
  render: ({ t }) => <p>{t("intro")}</p>,
});
`;

const REMINDER_WITHOUT_LITERAL_ID = `const REMINDER_ID = "billing.reminder";
export const reminderEmail = defineEmail({
  id: REMINDER_ID,
  subject: ({ t }) => t("subject"),
  render: () => <p>body</p>,
});
`;

const FOOTER_SOURCE = `export function BillingFooter() {
  return <EmailText>Billing</EmailText>;
}
`;

describe("emailTemplates", () => {
  it("reads the literal id of a project template and keeps its path and source", () => {
    expect(
      emailTemplates([{ path: REMINDER_PATH, source: REMINDER_SOURCE }]),
    ).toEqual({
      templates: [
        {
          path: "src/features/billing/emails/reminder.tsx",
          source: REMINDER_SOURCE,
          id: "billing.reminder",
        },
      ],
      withoutId: [],
    });
  });

  it.each([
    ["no space", 'defineEmail({ id:"billing.reminder" });'],
    [
      "a line break and indentation",
      'defineEmail({\n  id:\n    "billing.reminder",\n});',
    ],
  ])("reads an id with %s before the quote", (_name, source) => {
    const { templates, withoutId } = emailTemplates([
      { path: "reminder.tsx", source },
    ]);

    expect(templates.map(({ id }) => id)).toEqual(["billing.reminder"]);
    expect(withoutId).toEqual([]);
  });

  it("takes the id of the email, not an id that stands before it", () => {
    const { templates } = emailTemplates([
      {
        path: "reminder.tsx",
        source:
          'const footer = { id: "billing.footer" };\nexport const reminder = defineEmail({ id: "billing.reminder" });\n',
      },
    ]);

    expect(templates.map(({ id }) => id)).toEqual(["billing.reminder"]);
  });

  it("does not take an id that stands before an email without a literal id", () => {
    const { templates, withoutId } = emailTemplates([
      {
        path: "reminder.tsx",
        source:
          'const footer = { id: "billing.footer" };\nexport const reminder = defineEmail({ id: REMINDER_ID });\n',
      },
    ]);

    expect(templates).toEqual([]);
    expect(withoutId).toEqual(["reminder.tsx"]);
  });

  it.each([
    ["one type argument", "defineEmail<typeof schema>({"],
    ["two type arguments", "defineEmail<typeof schema, Messages>({"],
    [
      "nested type arguments",
      "defineEmail<z.ZodObject<{ days: z.ZodNumber }>>({",
    ],
    [
      "type arguments on lines of their own",
      "defineEmail<\n  typeof schema\n>({",
    ],
  ])("reads the id of a template with %s", (_name, call) => {
    const { templates, withoutId } = emailTemplates([
      {
        path: "reminder.tsx",
        source: `export const reminder = ${call}\n  id: "billing.reminder",\n});\n`,
      },
    ]);

    expect(templates.map(({ id }) => id)).toEqual(["billing.reminder"]);
    expect(withoutId).toEqual([]);
  });

  it("names a template with type arguments whose id is not a literal", () => {
    expect(
      emailTemplates([
        {
          path: "reminder.tsx",
          source: "defineEmail<typeof schema>({ id: REMINDER_ID });\n",
        },
      ]),
    ).toEqual({ templates: [], withoutId: ["reminder.tsx"] });
  });

  it("leaves out a file that imports defineEmail and never calls it", () => {
    expect(
      emailTemplates([
        {
          path: "types.ts",
          source:
            'import type { defineEmail } from "@/shared/lib/mail";\nexport const row = { id: "billing.row" };\n',
        },
      ]),
    ).toEqual({ templates: [], withoutId: [] });
  });

  it("names a template whose id is not a literal", () => {
    expect(
      emailTemplates([
        { path: REMINDER_PATH, source: REMINDER_WITHOUT_LITERAL_ID },
      ]),
    ).toEqual({
      templates: [],
      withoutId: ["src/features/billing/emails/reminder.tsx"],
    });
  });

  it("leaves out a shared component that defines no email", () => {
    expect(
      emailTemplates([
        {
          path: "src/features/billing/emails/billing-footer.tsx",
          source: FOOTER_SOURCE,
        },
      ]),
    ).toEqual({ templates: [], withoutId: [] });
  });

  it("leaves out a shared component that has an id of its own", () => {
    expect(
      emailTemplates([
        {
          path: "src/features/billing/emails/billing-footer.tsx",
          source: `export const footer = { id: "billing.footer" };\n`,
        },
      ]),
    ).toEqual({ templates: [], withoutId: [] });
  });

  it("returns empty lists for no files", () => {
    expect(emailTemplates([])).toEqual({ templates: [], withoutId: [] });
  });

  it("sorts each file of a mixed list into its own group", () => {
    const { templates, withoutId } = emailTemplates([
      { path: "footer.tsx", source: FOOTER_SOURCE },
      { path: "unnamed.tsx", source: REMINDER_WITHOUT_LITERAL_ID },
      { path: "reminder.tsx", source: REMINDER_SOURCE },
      { path: "password-reset.tsx", source: PASSWORD_RESET_SOURCE },
    ]);

    expect(templates.map(({ path: file, id }) => ({ file, id }))).toEqual([
      { file: "reminder.tsx", id: "billing.reminder" },
      { file: "password-reset.tsx", id: "auth.password-reset" },
    ]);
    expect(withoutId).toEqual(["unnamed.tsx"]);
  });

  it("gives the message check a project template with a missing key", () => {
    const { templates } = emailTemplates([
      { path: REMINDER_PATH, source: REMINDER_SOURCE },
    ]);

    expect(
      findMissingEmailMessageKeys({
        files: templates,
        messages: {
          en: { billing: { emails: { reminder: { intro: "Hello" } } } },
          pl: {
            billing: {
              emails: { reminder: { subject: "Faktura", intro: "Cześć" } },
            },
          },
        },
        locales: ["en", "pl"],
      }),
    ).toEqual([
      "src/features/billing/emails/reminder.tsx: missing en message billing.emails.reminder.subject",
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

const CORE_EMAIL_DIRECTORIES = [
  "src/shared/lib/mail/emails",
  "src/features/auth/emails",
  "src/features/organizations/emails",
  "src/features/users/emails",
];

function repositoryTemplates() {
  const features = fs.readdirSync(path.join(repoRoot, "src/features"));
  const paths = [
    ...emailFilesIn("src/shared/lib/mail/emails"),
    ...features.flatMap((feature) =>
      emailFilesIn(`src/features/${feature}/emails`),
    ),
  ];
  return emailTemplates(
    paths.map((relative) => ({
      path: relative,
      source: fs.readFileSync(path.join(repoRoot, relative), "utf8"),
    })),
  );
}

describe("repository email templates", () => {
  it("have a literal id", () => {
    expect(repositoryTemplates().withoutId).toEqual([]);
  });

  it("of the core are exactly the known ones", () => {
    const coreIds = repositoryTemplates()
      .templates.filter((template) =>
        CORE_EMAIL_DIRECTORIES.includes(path.posix.dirname(template.path)),
      )
      .map((template) => template.id)
      .sort();

    expect(coreIds).toEqual([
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

  it("use only message keys that exist in every locale, in the project's modules too", () => {
    expect(
      findMissingEmailMessageKeys({
        files: repositoryTemplates().templates,
        messages: Object.fromEntries(
          locales.map((locale) => [locale, repositoryMessages(locale)]),
        ),
        locales,
      }),
    ).toEqual([]);
  });
});
