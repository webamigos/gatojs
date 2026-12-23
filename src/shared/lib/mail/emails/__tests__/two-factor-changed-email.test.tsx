// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "console" as string | undefined,
  SMTP_URL: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  APP_URL: "https://app.example.com",
  TARGET_ENV: "test" as string,
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock, gatoConfig: {} }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
}));

import { sendEmail } from "@/shared/lib/mail";
import { twoFactorChangedEmail } from "@/shared/lib/mail/emails";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";

type Change =
  | "enabled"
  | "disabled"
  | "backup-codes-regenerated"
  | "backup-code-used"
  | "reset";

const FOOTER_EN = "If this was not you, contact your administrator.";
const FOOTER_PL = "Jeśli to nie Ty, skontaktuj się z administratorem.";

const TEXTS: [Change, number | null, string, string][] = [
  [
    "enabled",
    null,
    "Two-factor authentication was turned on.",
    "Uwierzytelnianie dwuskładnikowe zostało włączone.",
  ],
  [
    "disabled",
    null,
    "Two-factor authentication was turned off.",
    "Uwierzytelnianie dwuskładnikowe zostało wyłączone.",
  ],
  [
    "backup-codes-regenerated",
    null,
    "New backup codes were created. The previous ones no longer work.",
    "Utworzono nowe kody zapasowe. Poprzednie przestały działać.",
  ],
  [
    "backup-code-used",
    1,
    "A backup code was used to sign in. Codes left: 1.",
    "Do zalogowania użyto kodu zapasowego. Pozostałe kody: 1.",
  ],
  [
    "backup-code-used",
    0,
    "A backup code was used to sign in. Codes left: 0.",
    "Do zalogowania użyto kodu zapasowego. Pozostałe kody: 0.",
  ],
  [
    "reset",
    null,
    "An administrator reset two-factor authentication. Your password alone signs you in until you turn it on again.",
    "Administrator zresetował uwierzytelnianie dwuskładnikowe. Do logowania wystarczy hasło, dopóki nie włączysz go ponownie.",
  ],
];

let capture: MailCapture;

async function send(
  locale: "pl" | "en",
  change: Change,
  remaining: number | null,
  otherSessionsEnded = false,
) {
  await sendEmail({
    template: twoFactorChangedEmail,
    to: "anna@example.com",
    props: { change, remaining, otherSessionsEnded },
    locale,
  });
  const [mail] = capture.sent;
  return {
    subject: mail?.subject,
    templateId: mail?.templateId,
    sensitive: mail?.sensitive,
    text: (mail?.text ?? "").replace(/\s+/g, " ").trim(),
    html: (mail?.html ?? "").replace(/<!--.*?-->/g, ""),
  };
}

beforeEach(() => {
  capture = captureMail();
});

afterEach(() => {
  capture.restore();
});

describe("auth.two-factor-changed mail", () => {
  it("has its id and is not sensitive", async () => {
    const mail = await send("en", "enabled", null);

    expect(twoFactorChangedEmail.id).toBe("auth.two-factor-changed");
    expect(mail.templateId).toBe("auth.two-factor-changed");
    expect(mail.sensitive).toBe(false);
  });

  it.each(TEXTS)("en: %s (%s left)", async (change, remaining, english) => {
    const mail = await send("en", change, remaining);

    expect(mail.subject).toBe("A change in your account security");
    expect(mail.text).toContain(english);
    expect(mail.text).not.toContain("Your other sessions were ended.");
    expect(mail.text).toContain(FOOTER_EN);
    expect(mail.text.indexOf(FOOTER_EN)).toBeGreaterThan(
      mail.text.indexOf(english),
    );
    expect(mail.html).toContain('lang="en"');
  });

  it.each(TEXTS)("pl: %s (%s left)", async (change, remaining, _en, polish) => {
    const mail = await send("pl", change, remaining);

    expect(mail.subject).toBe("Zmiana w zabezpieczeniach konta");
    expect(mail.text).toContain(polish);
    expect(mail.text).not.toContain("Pozostałe sesje zostały zakończone.");
    expect(mail.text).toContain(FOOTER_PL);
    expect(mail.text.indexOf(FOOTER_PL)).toBeGreaterThan(
      mail.text.indexOf(polish),
    );
    expect(mail.html).toContain('lang="pl"');
  });

  it.each([
    [
      "en",
      "enabled",
      "Two-factor authentication was turned on. Your other sessions were ended.",
    ],
    [
      "en",
      "disabled",
      "Two-factor authentication was turned off. Your other sessions were ended.",
    ],
    [
      "pl",
      "enabled",
      "Uwierzytelnianie dwuskładnikowe zostało włączone. Pozostałe sesje zostały zakończone.",
    ],
    [
      "pl",
      "disabled",
      "Uwierzytelnianie dwuskładnikowe zostało wyłączone. Pozostałe sesje zostały zakończone.",
    ],
  ] as const)(
    "%s: %s says in the same paragraph that the other sessions ended",
    async (locale, change, paragraph) => {
      const mail = await send(locale, change, null, true);

      expect(mail.html).toContain(paragraph);
    },
  );

  it("carries no link", async () => {
    const mail = await send("en", "backup-code-used", 1);

    expect(mail.text).toContain("Codes left: 1.");
    expect(mail.html).not.toContain("href=");
  });

  it.each([
    { change: "other", remaining: null, otherSessionsEnded: false },
    { change: "enabled", remaining: "1", otherSessionsEnded: false },
    { change: "enabled", remaining: null, otherSessionsEnded: "yes" },
    { change: "enabled", remaining: null },
    { remaining: null, otherSessionsEnded: false },
  ])("refuses the props %j", (props) => {
    expect(twoFactorChangedEmail.props.safeParse(props).success).toBe(false);
  });
});
