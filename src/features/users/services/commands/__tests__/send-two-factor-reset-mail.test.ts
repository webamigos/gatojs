import { inspect } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));

vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail,
}));

import { logger } from "@/shared/lib/logger";
import { sendTwoFactorResetMail } from "../send-two-factor-reset-mail";

const USER_ID = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";
const EMAIL = "anna@example.com";

function send(): Promise<boolean> {
  return sendTwoFactorResetMail({
    userId: USER_ID,
    email: EMAIL,
    locale: "pl",
  });
}

function silenced(level: "warn" | "error") {
  return vi.spyOn(logger, level).mockImplementation(() => undefined);
}

function loggedLines() {
  const warned = silenced("warn");
  const failed = silenced("error");
  return () => ({ warned: warned.mock.calls, failed: failed.mock.calls });
}

beforeEach(() => {
  vi.restoreAllMocks();
  sendEmail.mockReset().mockResolvedValue({ ok: true, queued: false, id: "1" });
});

describe("the mail after an administrator's reset", () => {
  it("says that the factor was reset, in the given language, and logs nothing when it is sent", async () => {
    const logged = loggedLines();

    expect(await send()).toBe(true);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0]?.[0]).toMatchObject({
      template: { id: "auth.two-factor-changed" },
      to: EMAIL,
      props: { change: "reset", remaining: null, otherSessionsEnded: false },
      locale: "pl",
    });
    expect(logged()).toEqual({ warned: [], failed: [] });
  });

  it("is not only queued, so that a refusal by the provider reaches the administrator", async () => {
    loggedLines();
    sendEmail.mockImplementation(async ({ delivery }: { delivery?: string }) =>
      delivery === "direct"
        ? { ok: false, code: "mail.provider-failed" }
        : { ok: true, queued: true, id: "1" },
    );

    expect(await send()).toBe(false);
  });

  it("refused by the provider is logged with the user and the code, without the address", async () => {
    const logged = loggedLines();
    sendEmail.mockResolvedValue({ ok: false, code: "mail.provider-failed" });

    expect(await send()).toBe(false);

    expect(logged()).toEqual({
      warned: [
        [
          expect.stringMatching(/^\[USERS\] \S/),
          { userId: USER_ID, code: "mail.provider-failed" },
        ],
      ],
      failed: [],
    });
    expect(inspect(logged(), { depth: null })).not.toContain(EMAIL);
  });

  it("that throws is logged with the user and the error, and does not fail the reset", async () => {
    const logged = loggedLines();
    const failure = new Error("template failed");
    sendEmail.mockRejectedValue(failure);

    expect(await send()).toBe(false);

    expect(logged()).toEqual({
      warned: [],
      failed: [
        [
          expect.stringMatching(/^\[USERS\] \S/),
          { userId: USER_ID, error: failure },
        ],
      ],
    });
  });
});
