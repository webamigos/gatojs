// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv, mockLogger } = vi.hoisted(() => ({
  mockPrisma: {
    session: { create: vi.fn() },
    member: { findFirst: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
    organization: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "https://app.example.com/",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
    MAIL_PROVIDER: undefined as string | undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
  },
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme App", slug: "acme-app" },
}));

import { auth } from "../index";
import type { MailCapture } from "@/shared/lib/mail/testing";
import { captureMail } from "@/shared/lib/mail/testing";

type ResetHook = (
  data: { user: { email: string }; url: string; token: string },
  request?: Request,
) => Promise<void>;
type InvitationHook = (
  data: {
    id: string;
    email: string;
    organization: { name: string };
    inviter: { user: { name?: string } };
  },
  request?: Request,
) => Promise<void>;

const RESET_URL =
  "https://app.example.com/reset-password/tok123?callbackURL=%2F";

const sendResetPassword = auth.options.emailAndPassword
  ?.sendResetPassword as unknown as ResetHook;

const sendInvitationEmail = (
  auth.options.plugins?.find((plugin) => plugin.id === "organization") as
    { options: { sendInvitationEmail: InvitationHook } } | undefined
)?.options.sendInvitationEmail as InvitationHook;

function requestWithCookie(cookie: string, url = "https://app.example.com/x") {
  return new Request(url, { headers: { cookie } });
}

function resetData(url = RESET_URL) {
  return {
    user: { email: "ann@example.com" },
    url,
    token: "tok123",
  };
}

function invitationData(inviterName?: string) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    email: "bob@example.com",
    organization: { name: "Acme" },
    inviter: { user: { name: inviterName } },
  };
}

let outbox: MailCapture;

beforeEach(() => {
  mockLogger.info.mockReset();
  mockLogger.warn.mockReset();
  mockLogger.error.mockReset();
  mockEnv.APP_URL = "https://app.example.com/";
  outbox = captureMail();
});

afterEach(() => {
  outbox.restore();
});

describe("sendResetPassword hook", () => {
  it("a request with the NEXT_LOCALE=en cookie sends one direct, sensitive en reset mail with the link", async () => {
    await sendResetPassword(resetData(), requestWithCookie("NEXT_LOCALE=en"));

    expect(outbox.sent).toHaveLength(1);
    const entry = outbox.sent[0];
    expect(entry).toMatchObject({
      to: "ann@example.com",
      templateId: "auth.password-reset",
      locale: "en",
      subject: "Reset your password",
      delivery: "direct",
      sensitive: true,
    });
    expect(entry?.html).toContain(`href="${RESET_URL}"`);
    expect(entry?.html).toContain('lang="en"');
    expect(entry?.text).toContain(RESET_URL);
  });

  it("no request sends the pl mail", async () => {
    await sendResetPassword(resetData());

    expect(outbox.sent[0]).toMatchObject({
      locale: "pl",
      subject: "Zresetuj hasło",
    });
    expect(outbox.sent[0]?.html).toContain(
      "Otrzymaliśmy prośbę o zresetowanie hasła do Twojego konta.",
    );
    expect(outbox.sent[0]?.html).toContain("Link wygaśnie za 48 godzin.");
  });

  it("the referer path decides the locale when there is no cookie", async () => {
    await sendResetPassword(
      resetData(),
      new Request("https://app.example.com/api/auth/x", {
        headers: { referer: "https://app.example.com/en/forgot-password" },
      }),
    );

    expect(outbox.sent[0]?.locale).toBe("en");
  });

  it("two requests with different cookies get their own locale", async () => {
    await sendResetPassword(resetData(), requestWithCookie("NEXT_LOCALE=en"));
    await sendResetPassword(resetData(), requestWithCookie("NEXT_LOCALE=pl"));

    expect(outbox.sent.map((entry) => entry.locale)).toEqual(["en", "pl"]);
  });

  it("an unsupported cookie falls back to pl", async () => {
    await sendResetPassword(resetData(), requestWithCookie("NEXT_LOCALE=de"));

    expect(outbox.sent[0]?.locale).toBe("pl");
  });

  it("a malformed url is logged and does not throw into better-auth", async () => {
    await expect(
      sendResetPassword(
        resetData("not a url"),
        requestWithCookie("NEXT_LOCALE=en"),
      ),
    ).resolves.toBeUndefined();

    expect(outbox.sent).toEqual([]);
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it("a failing provider is logged without the address or the link and does not throw", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });

    await expect(
      sendResetPassword(resetData(), requestWithCookie("NEXT_LOCALE=en")),
    ).resolves.toBeUndefined();

    expect(mockLogger.error).toHaveBeenCalled();
    const logged = JSON.stringify(mockLogger.error.mock.calls);
    expect(logged).not.toContain("tok123");
    expect(logged).not.toContain("ann@example.com");
  });
});

describe("sendInvitationEmail hook", () => {
  it("en with an inviter links to APP_URL without a double slash and names inviter and organization", async () => {
    await sendInvitationEmail(
      invitationData("Ann"),
      requestWithCookie("NEXT_LOCALE=en"),
    );

    expect(outbox.sent).toHaveLength(1);
    const entry = outbox.sent[0];
    expect(entry).toMatchObject({
      to: "bob@example.com",
      templateId: "organizations.invitation",
      locale: "en",
      subject: "Invitation to Acme",
      delivery: "direct",
      sensitive: true,
    });
    expect(entry?.html).toContain(
      'href="https://app.example.com/accept-invitation/11111111-1111-4111-8111-111111111111_EQEEpsFeOfkzIeJDN72dRh2UpXIT__6JBJCCPIfkI4A"',
    );
    expect(entry?.text).toContain("Ann invites you to the organization Acme.");
  });

  it("pl with an inviter", async () => {
    await sendInvitationEmail(
      invitationData("Ann"),
      requestWithCookie("NEXT_LOCALE=pl"),
    );

    expect(outbox.sent[0]?.subject).toBe("Zaproszenie do Acme");
    expect(outbox.sent[0]?.text).toContain(
      "Ann zaprasza Cię do organizacji Acme.",
    );
  });

  it("a missing inviter name uses the neutral sentence in en and pl", async () => {
    await sendInvitationEmail(
      invitationData(),
      requestWithCookie("NEXT_LOCALE=en"),
    );
    await sendInvitationEmail(
      invitationData(),
      requestWithCookie("NEXT_LOCALE=pl"),
    );

    expect(outbox.sent[0]?.text).toContain(
      "You have been invited to the organization Acme.",
    );
    expect(outbox.sent[1]?.text).toContain(
      "Zaproszono Cię do organizacji Acme.",
    );
  });

  it("no request sends the pl mail", async () => {
    await sendInvitationEmail(invitationData("Ann"));

    expect(outbox.sent[0]).toMatchObject({
      locale: "pl",
      subject: "Zaproszenie do Acme",
    });
  });

  it("the link comes from APP_URL, never from the request host or forwarded headers", async () => {
    const hostile = new Request("https://evil.example.net/api/auth/x", {
      headers: {
        cookie: "NEXT_LOCALE=en",
        host: "evil.example.net",
        origin: "https://evil.example.net",
        "x-forwarded-host": "evil.example.net",
        referer: "https://evil.example.net/en/x",
      },
    });

    await sendInvitationEmail(invitationData("Ann"), hostile);

    expect(outbox.sent[0]?.html).toContain(
      'href="https://app.example.com/accept-invitation/11111111-1111-4111-8111-111111111111_EQEEpsFeOfkzIeJDN72dRh2UpXIT__6JBJCCPIfkI4A"',
    );
    expect(outbox.sent[0]?.html).not.toContain("evil.example.net");
    expect(outbox.sent[0]?.text).not.toContain("evil.example.net");
  });

  it("an APP_URL without a trailing slash gives the same link", async () => {
    mockEnv.APP_URL = "https://app.example.com";

    await sendInvitationEmail(invitationData("Ann"));

    expect(outbox.sent[0]?.html).toContain(
      'href="https://app.example.com/accept-invitation/11111111-1111-4111-8111-111111111111_EQEEpsFeOfkzIeJDN72dRh2UpXIT__6JBJCCPIfkI4A"',
    );
  });

  it("a failing provider is logged without the address and does not throw", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });

    await expect(
      sendInvitationEmail(invitationData("Ann")),
    ).resolves.toBeUndefined();

    expect(mockLogger.error).toHaveBeenCalled();
    expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain(
      "bob@example.com",
    );
  });

  it("an organization name with a line break still sends the invitation with a single-line subject", async () => {
    await sendInvitationEmail(
      {
        ...invitationData("Ann"),
        organization: { name: "Acme\r\nBcc: x@y.z" },
      },
      requestWithCookie("NEXT_LOCALE=en"),
    );

    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]?.subject).toBe("Invitation to Acme Bcc: x@y.z");
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("an invalid APP_URL produces a props error that is logged and not thrown", async () => {
    mockEnv.APP_URL = "not a url";

    await expect(
      sendInvitationEmail(invitationData("Ann")),
    ).resolves.toBeUndefined();

    expect(outbox.sent).toEqual([]);
    expect(mockLogger.error).toHaveBeenCalled();
  });
});
