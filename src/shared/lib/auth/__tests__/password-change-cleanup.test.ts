import { beforeEach, describe, expect, it, vi } from "vitest";

const { countSessions, deleteSessions, deleteVerifications } = vi.hoisted(
  () => ({
    countSessions: vi.fn(),
    deleteSessions: vi.fn(),
    deleteVerifications: vi.fn(),
  }),
);

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    session: { count: countSessions, deleteMany: deleteSessions },
    verification: { deleteMany: deleteVerifications },
  },
}));

import { logger } from "@/shared/lib/logger";
import {
  assertFactorUnchanged,
  assertPasswordChangeSessionAlive,
  cleanUpAfterPasswordReset,
  cleanUpAfterPasswordStored,
  cleanUpAfterSessionReplaced,
  keepPasswordChangeSession,
  passwordWasStored,
} from "../password-change-cleanup";
import {
  FORGOTTEN_SESSION_COOKIES,
  insideEndpoint,
  openSession,
  SESSION_EXPIRED,
} from "./auth-endpoint-context";

const CHANGE = "/change-password";
const VERIFY_TOTP = "/two-factor/verify-totp";
const SESSION_ID = "0d5b7c0e-3a6f-4f0c-9b51-6f3e1c2d4a01";
const OTHER_SESSION_ID = "1e6c8d1f-4b70-4a1d-8c62-7a4f2d3e5b02";
const NEW_SESSION_ID = "2f7d9e20-5c81-4b2e-9d73-8b503e4f6c03";
const USER_ID = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";
const OWN_SESSION = openSession({ id: SESSION_ID, userId: USER_ID });

function storedSessions(...ids: string[]): void {
  countSessions.mockImplementation(
    async (args?: { where?: { id?: string } }) => {
      const wanted = args?.where?.id;
      return wanted === undefined
        ? ids.length
        : ids.filter((id) => id === wanted).length;
    },
  );
}

function silencedErrors() {
  return vi.spyOn(logger, "error").mockImplementation(() => undefined);
}

beforeEach(() => {
  vi.restoreAllMocks();
  countSessions.mockReset();
  deleteSessions.mockReset().mockResolvedValue({ count: 0 });
  deleteVerifications.mockReset().mockResolvedValue({ count: 0 });
  storedSessions(SESSION_ID, OTHER_SESSION_ID);
});

describe("storing a new password", () => {
  function store(path: string, session: typeof OWN_SESSION | null) {
    return insideEndpoint({ path, session }, (context) =>
      assertPasswordChangeSessionAlive({ settingOn: true, context }),
    );
  }

  it("goes on while the session that sent the request exists", async () => {
    expect((await store(CHANGE, OWN_SESSION)).error).toBeUndefined();
  });

  it("is refused with 401 when only another session is left", async () => {
    storedSessions(OTHER_SESSION_ID);

    const { error, setCookies } = await store(CHANGE, OWN_SESSION);

    expect(error).toMatchObject(SESSION_EXPIRED);
    expect(setCookies).toEqual(FORGOTTEN_SESSION_COOKIES);
  });

  it("is refused with 401 without a session", async () => {
    const { error, setCookies } = await store(CHANGE, null);

    expect(error).toMatchObject(SESSION_EXPIRED);
    expect(setCookies).toEqual(FORGOTTEN_SESSION_COOKIES);
  });

  it("by the reset link does not need a session", async () => {
    storedSessions();

    expect((await store("/reset-password", null)).error).toBeUndefined();
  });

  it("with the setting off is not checked", async () => {
    storedSessions();

    const { error } = await insideEndpoint(
      { path: CHANGE, session: OWN_SESSION },
      (context) =>
        assertPasswordChangeSessionAlive({ settingOn: false, context }),
    );

    expect(error).toBeUndefined();
  });

  it.each([null, undefined])(
    "outside a request (context %s) is not checked",
    async (context) => {
      storedSessions();

      await expect(
        assertPasswordChangeSessionAlive({ settingOn: true, context }),
      ).resolves.toBeUndefined();
    },
  );
});

describe("the sessions better-auth wants to delete during a password change", () => {
  function keep(input: { path: string; settingOn: boolean }) {
    return insideEndpoint(
      { path: input.path, session: OWN_SESSION },
      (context) =>
        keepPasswordChangeSession({
          settingOn: input.settingOn,
          context,
          userId: USER_ID,
        }),
    );
  }

  it("are all ended except the one that sent the request", async () => {
    const { result } = await keep({ path: CHANGE, settingOn: true });

    expect(result).toBe(false);
    expect(deleteSessions.mock.calls).toEqual([
      [
        {
          where: {
            OR: [{ userId: USER_ID }, { impersonatedBy: USER_ID }],
            id: { not: SESSION_ID },
          },
        },
      ],
    ]);
  });

  it("stay when the session that sent the request was ended meanwhile, and the change is refused", async () => {
    storedSessions(OTHER_SESSION_ID);

    const { error } = await keep({ path: CHANGE, settingOn: true });

    expect(error).toMatchObject(SESSION_EXPIRED);
    expect(deleteSessions).not.toHaveBeenCalled();
  });

  it.each([
    ["with the setting off", CHANGE, false],
    ["on another path", "/revoke-sessions", true],
  ])("%s are left to better-auth", async (_case, path, settingOn) => {
    const { result, error } = await keep({ path, settingOn });

    expect(error).toBeUndefined();
    expect(result).toBeUndefined();
    expect(deleteSessions).not.toHaveBeenCalled();
  });

  it.each([null, undefined])(
    "outside a request (context %s) are left to better-auth",
    async (context) => {
      await expect(
        keepPasswordChangeSession({
          settingOn: true,
          context,
          userId: USER_ID,
        }),
      ).resolves.toBeUndefined();

      expect(deleteSessions).not.toHaveBeenCalled();
    },
  );
});

describe("the new session of a password change", () => {
  function check(input: {
    before: boolean | null | undefined;
    now: boolean;
    path?: string;
    settingOn?: boolean;
  }) {
    const { before, now, path = CHANGE, settingOn = true } = input;
    const session = openSession({
      id: SESSION_ID,
      userId: USER_ID,
      twoFactorEnabled: before,
    });
    return insideEndpoint({ path, session }, (context) =>
      assertFactorUnchanged({ settingOn, context, twoFactorEnabled: now }),
    );
  }

  it.each([
    ["turned on", false, true],
    ["turned on for the first time", null, true],
    ["reset", true, false],
  ])(
    "is refused with 401 when the factor was %s meanwhile",
    async (_case, before, now) => {
      const { error, setCookies } = await check({ before, now });

      expect(error).toMatchObject(SESSION_EXPIRED);
      expect(setCookies).toEqual(FORGOTTEN_SESSION_COOKIES);
    },
  );

  it.each([
    [true, true],
    [false, false],
    [null, false],
    [undefined, false],
  ])("is accepted when the factor was %s and is %s", async (before, now) => {
    expect((await check({ before, now })).error).toBeUndefined();
  });

  it.each([
    ["with the setting off", { settingOn: false }],
    ["on another path", { path: "/sign-in/email" }],
    ["when the first code turns the factor on", { path: VERIFY_TOTP }],
  ])("%s is not compared", async (_case, where) => {
    const { error } = await check({ before: false, now: true, ...where });

    expect(error).toBeUndefined();
  });

  it("without a session at the start counts as a change only when the factor is on", async () => {
    function withoutSession(twoFactorEnabled: boolean) {
      return insideEndpoint({ path: CHANGE, session: null }, (context) =>
        assertFactorUnchanged({ settingOn: true, context, twoFactorEnabled }),
      );
    }

    expect((await withoutSession(true)).error).toMatchObject(SESSION_EXPIRED);
    expect((await withoutSession(false)).error).toBeUndefined();
  });

  it.each([null, undefined])(
    "outside a request (context %s) is not compared",
    (context) => {
      expect(() =>
        assertFactorUnchanged({
          settingOn: true,
          context,
          twoFactorEnabled: true,
        }),
      ).not.toThrow();
    },
  );
});

describe("after the new password was stored", () => {
  function stored(input: { path: string; settingOn: boolean }) {
    return insideEndpoint(
      { path: input.path, session: OWN_SESSION },
      async (context) => {
        await cleanUpAfterPasswordStored({
          settingOn: input.settingOn,
          context,
          userId: USER_ID,
        });
        return passwordWasStored(context.context);
      },
    );
  }

  it("the request is remembered as one that stored it", async () => {
    expect(await stored({ path: CHANGE, settingOn: true })).toMatchObject({
      result: true,
    });
  });

  it.each([
    ["with the setting off", CHANGE, false],
    ["on another path", "/reset-password", true],
  ])("%s nothing is ended", async (_case, path, settingOn) => {
    expect(await stored({ path, settingOn })).toMatchObject({ result: false });
    expect(deleteVerifications).not.toHaveBeenCalled();
  });

  it.each([null, undefined])(
    "outside a request (context %s) nothing is ended",
    async (context) => {
      await expect(
        cleanUpAfterPasswordStored({
          settingOn: true,
          context,
          userId: USER_ID,
        }),
      ).resolves.toBeUndefined();

      expect(deleteVerifications).not.toHaveBeenCalled();
    },
  );

  it("a failed end of the waiting sign-ins is logged and the change goes on", async () => {
    const logged = silencedErrors();
    const failure = new Error("verifications locked");
    deleteVerifications.mockRejectedValue(failure);

    expect(await stored({ path: CHANGE, settingOn: true })).toMatchObject({
      result: true,
    });

    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^\[AUTH\] \S/),
        { path: CHANGE, userId: USER_ID, error: failure },
      ],
    ]);
  });
});

describe("after the session was replaced", () => {
  function replaced(path: string) {
    return insideEndpoint({ path, session: OWN_SESSION }, (context) =>
      cleanUpAfterSessionReplaced({
        context,
        userId: USER_ID,
        sessionId: NEW_SESSION_ID,
      }),
    );
  }

  it("by a password change every session but the new one is ended", async () => {
    await replaced(CHANGE);

    expect(deleteSessions.mock.calls).toEqual([
      [
        {
          where: {
            OR: [{ userId: USER_ID }, { impersonatedBy: USER_ID }],
            id: { not: NEW_SESSION_ID },
          },
        },
      ],
    ]);
  });

  it("by a plain sign-in no session is ended", async () => {
    await replaced("/sign-in/email");

    expect(deleteSessions).not.toHaveBeenCalled();
  });

  it.each([null, undefined])(
    "outside a request (context %s) no session is ended",
    async (context) => {
      await expect(
        cleanUpAfterSessionReplaced({
          context,
          userId: USER_ID,
          sessionId: NEW_SESSION_ID,
        }),
      ).resolves.toBeUndefined();

      expect(deleteSessions).not.toHaveBeenCalled();
    },
  );

  it("a failed end of the other sessions is logged and the change goes on", async () => {
    const logged = silencedErrors();
    const failure = new Error("sessions locked");
    deleteSessions.mockRejectedValue(failure);

    expect((await replaced(CHANGE)).error).toBeUndefined();

    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^\[AUTH\] \S/),
        { path: CHANGE, userId: USER_ID, error: failure },
      ],
    ]);
  });
});

describe("after a password reset by mail", () => {
  const RESET = "/reset-password";

  it("a failed end of the waiting sign-ins is logged and the sessions still end", async () => {
    const logged = silencedErrors();
    const failure = new Error("verifications locked");
    deleteVerifications.mockRejectedValue(failure);

    await cleanUpAfterPasswordReset({ settingOn: true, userId: USER_ID });

    expect(deleteSessions).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^\[AUTH\] \S/),
        { path: RESET, userId: USER_ID, error: failure },
      ],
    ]);
  });

  it("a failed end of the sessions is logged", async () => {
    const logged = silencedErrors();
    const failure = new Error("sessions locked");
    deleteSessions.mockRejectedValue(failure);

    await cleanUpAfterPasswordReset({ settingOn: true, userId: USER_ID });

    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^\[AUTH\] \S/),
        { path: RESET, userId: USER_ID, error: failure },
      ],
    ]);
  });

  it("with the setting off ends the sessions and leaves the waiting sign-ins to the project's own plugin", async () => {
    await cleanUpAfterPasswordReset({ settingOn: false, userId: USER_ID });

    expect(deleteSessions).toHaveBeenCalledTimes(1);
    expect(deleteVerifications).not.toHaveBeenCalled();
  });
});
