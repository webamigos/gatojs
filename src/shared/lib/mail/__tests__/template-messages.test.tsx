// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";

const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "console" as const,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  APP_URL: "https://app.example.com",
  TARGET_ENV: "test" as string,
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock, gatoConfig: {} }));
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

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type Emails = typeof import("@/shared/lib/mail/emails");

let mail: Mail;
let testing: Testing;
let emails: Emails;
let capture: ReturnType<Testing["captureMail"]>;

function template(messages: Record<string, { greeting: string }>) {
  return mail.defineEmail({
    id: "test.messages",
    props: z.object({ name: z.string() }),
    messages: messages as never,
    subject: ({ messages: picked, props }: never) =>
      `${(picked as { greeting: string }).greeting} ${(props as { name: string }).name}`,
    render: ({ messages: picked }: never) => (
      <p>{(picked as { greeting: string }).greeting} body</p>
    ),
  } as never);
}

describe("template messages", () => {
  beforeEach(async () => {
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    testing = await import("@/shared/lib/mail/testing");
    emails = await import("@/shared/lib/mail/emails");
    capture = testing.captureMail();
  });

  afterEach(() => {
    capture.restore();
  });

  it("gives the subject and render contexts the messages of the locale", async () => {
    const greeting = template({
      en: { greeting: "Hello" },
      pl: { greeting: "Cześć" },
    });

    await mail.sendEmail({
      template: greeting,
      to: "ann@example.com",
      props: { name: "Ann" },
      locale: "pl",
    });

    expect(capture.sent[0]?.subject).toBe("Cześć Ann");
    expect(capture.sent[0]?.html).toContain("Cześć body");
  });

  it("falls back to the English messages for a locale without its own", async () => {
    const greeting = template({ en: { greeting: "Hello" } });

    await mail.sendEmail({
      template: greeting,
      to: "ann@example.com",
      props: { name: "Ann" },
      locale: "pl",
    });

    expect(capture.sent[0]?.subject).toBe("Hello Ann");
    expect(capture.sent[0]?.html).toContain("Hello body");
  });

  it("keeps the messages on the definition", () => {
    const messages = { en: { greeting: "Hello" } };

    expect(template(messages).messages).toBe(messages);
  });

  it("keeps no inline copy on the core email definitions", () => {
    expect(emails.passwordResetEmail.messages).toBeUndefined();
    expect(emails.welcomeSetPasswordEmail.messages).toBeUndefined();
    expect(emails.organizationInvitationEmail.messages).toBeUndefined();
  });

  it("keeps the password reset copy under auth.emails.password-reset in both locales", () => {
    expect(authEn.emails["password-reset"].subject).toBe("Reset your password");
    expect(authEn.emails["password-reset"].button).toBe("Reset password");
    expect(authPl.emails["password-reset"].subject).toBe("Zresetuj hasło");
    expect(authPl.emails["password-reset"].footer).toBe(
      "Jeśli nie prosiłeś o reset hasła, zignoruj tę wiadomość. Link wygaśnie za 48 godzin.",
    );
  });

  it("renders the password reset subject from the auth module messages", async () => {
    await mail.sendEmail({
      template: emails.passwordResetEmail,
      to: "ann@example.com",
      props: { resetUrl: "https://app.example.com/reset/abc" },
      locale: "en",
    });

    expect(capture.sent[0]?.subject).toBe("Reset your password");
  });
});
