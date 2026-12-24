// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "https://app.example.com/",
    MAIL_PROVIDER: undefined as string | undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { sendInvitationMail, type InvitationMail } from "../invitation-mail";

const LINK =
  "https://app.example.com/accept-invitation/11111111-1111-4111-8111-111111111111_EQEEpsFeOfkzIeJDN72dRh2UpXIT__6JBJCCPIfkI4A";

const MAIL: InvitationMail = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "bob@example.com",
  organizationName: "Acme",
  inviterName: "Ann",
  locale: "en",
};

let outbox: MailCapture;

beforeEach(() => {
  mockEnv.APP_URL = "https://app.example.com/";
  outbox = captureMail();
});

afterEach(() => {
  outbox.restore();
});

describe("sendInvitationMail", () => {
  it("sends one sensitive mail that names the inviter and the organization and carries the signed link", async () => {
    const result = await sendInvitationMail(MAIL);

    expect(result.ok).toBe(true);
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      to: "bob@example.com",
      templateId: "organizations.invitation",
      locale: "en",
      subject: "Invitation to Acme",
      sensitive: true,
    });
    expect(outbox.sent[0]?.html).toContain(`href="${LINK}"`);
    expect(outbox.sent[0]?.text).toContain(
      "Ann invites you to the organization Acme.",
    );
  });

  it("writes the mail in the given language", async () => {
    await sendInvitationMail({ ...MAIL, locale: "pl" });

    expect(outbox.sent[0]).toMatchObject({
      locale: "pl",
      subject: "Zaproszenie do Acme",
    });
    expect(outbox.sent[0]?.text).toContain(
      "Ann zaprasza Cię do organizacji Acme.",
    );
  });

  it("uses the neutral sentence without the name of the inviter", async () => {
    await sendInvitationMail({ ...MAIL, inviterName: undefined });

    expect(outbox.sent[0]?.text).toContain(
      "You have been invited to the organization Acme.",
    );
  });

  it("gives the same link when APP_URL has no trailing slash", async () => {
    mockEnv.APP_URL = "https://app.example.com";

    await sendInvitationMail(MAIL);

    expect(outbox.sent[0]?.html).toContain(`href="${LINK}"`);
  });

  it("returns the failure of the mail provider to the caller", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });

    expect(await sendInvitationMail(MAIL)).toMatchObject({
      ok: false,
      code: "mail.provider-failed",
    });
  });
});
