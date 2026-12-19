// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  env: {
    MAIL_PROVIDER: undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
    APP_URL: "https://app.example.com",
  },
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme App", slug: "acme-app" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import {
  sendVerificationEmailUnlessVerified,
  type SendCoreMail,
} from "../email-verification";

const URL_FROM_BETTER_AUTH =
  "https://app.example.com/api/auth/verify-email?token=tok123&callbackURL=%2F";
const VERIFY_URL =
  "https://app.example.com/api/auth/verify-email?token=tok123&callbackURL=%2Fsign-in%3Fverified%3D1";

const sendThroughRealMail: SendCoreMail = async (_request, build) => {
  const [mail, emails] = await Promise.all([
    import("@/shared/lib/mail"),
    import("@/shared/lib/mail/emails"),
  ]);
  await build(mail, emails, "en");
};

let outbox: MailCapture;

beforeEach(() => {
  outbox = captureMail();
});

afterEach(() => {
  outbox.restore();
});

describe("sendVerificationEmailUnlessVerified", () => {
  it("sends no mail to a user whose email is already verified", async () => {
    await sendVerificationEmailUnlessVerified(
      {
        user: { email: "a@example.com", emailVerified: true },
        url: URL_FROM_BETTER_AUTH,
      },
      undefined,
      sendThroughRealMail,
    );

    expect(outbox.sent).toEqual([]);
  });

  it("does not even start a mail for a verified user", async () => {
    let started = 0;
    const counting: SendCoreMail = async (request, build) => {
      started += 1;
      await sendThroughRealMail(request, build);
    };

    await sendVerificationEmailUnlessVerified(
      {
        user: { email: "a@example.com", emailVerified: true },
        url: URL_FROM_BETTER_AUTH,
      },
      undefined,
      counting,
    );

    expect(started).toBe(0);
  });

  it("sends one verification mail to an unverified user with the verified-callback link", async () => {
    await sendVerificationEmailUnlessVerified(
      {
        user: { email: "a@example.com", emailVerified: false },
        url: URL_FROM_BETTER_AUTH,
      },
      undefined,
      sendThroughRealMail,
    );

    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      templateId: "auth.email-verification",
      to: "a@example.com",
      props: { verifyUrl: VERIFY_URL },
    });
  });

  it("passes the request through so the mail follows its locale", async () => {
    const request = new Request("https://app.example.com/api/auth/sign-up", {
      headers: { cookie: "NEXT_LOCALE=en" },
    });
    const received: (Request | undefined)[] = [];
    const recording: SendCoreMail = async (given, build) => {
      received.push(given);
      await sendThroughRealMail(given, build);
    };

    await sendVerificationEmailUnlessVerified(
      {
        user: { email: "a@example.com", emailVerified: false },
        url: URL_FROM_BETTER_AUTH,
      },
      request,
      recording,
    );

    expect(received).toHaveLength(1);
    expect(received[0]).toBe(request);
  });
});
