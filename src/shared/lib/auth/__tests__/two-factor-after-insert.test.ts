import { beforeEach, describe, expect, it, vi } from "vitest";

type SessionRow = { id: string; userId: string };

const { readUser, removeSessions, logError } = vi.hoisted(() => ({
  readUser: vi.fn<(args: { where: { id: string } }) => Promise<unknown>>(),
  removeSessions:
    vi.fn<(args: { where: Partial<SessionRow> }) => Promise<unknown>>(),
  logError: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: readUser,
      findUniqueOrThrow: readUser,
      findFirst: readUser,
      findFirstOrThrow: readUser,
    },
    session: { delete: removeSessions, deleteMany: removeSessions },
  },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: logError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { confirmSecondFactorAfterInsert } from "../two-factor-session-guard";
import {
  insideEndpoint,
  openSession,
  SESSION_EXPIRED,
} from "./auth-endpoint-context";

const BASIA_ID = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";
const NEW_SESSION = { id: "session-new", userId: BASIA_ID };
const OTHER_SESSION = { id: "session-other", userId: BASIA_ID };
const FOREIGN_SESSION = { id: "session-foreign", userId: "user-celina" };

let stored: SessionRow[];

function confirm(
  input: { path?: string; settingOn?: boolean } = {},
): Promise<boolean> {
  return confirmSecondFactorAfterInsert({
    settingOn: input.settingOn ?? true,
    path: input.path,
    userId: BASIA_ID,
    sessionId: "session-new",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  stored = [NEW_SESSION, OTHER_SESSION, FOREIGN_SESSION];
  removeSessions.mockImplementation(async ({ where }) => {
    stored = stored.filter(
      (row) =>
        (where.id !== undefined && where.id !== row.id) ||
        (where.userId !== undefined && where.userId !== row.userId),
    );
    return {};
  });
});

describe("confirmSecondFactorAfterInsert with the factor on", () => {
  beforeEach(() => {
    readUser.mockImplementation(async ({ where }) => ({
      twoFactorEnabled: where.id === BASIA_ID,
    }));
  });

  it.each([
    "/magic-link/verify",
    "/callback/:id",
    "/test/sign-in",
    "/two-factor/verify-otp",
    "",
    undefined,
  ])("refuses the path %s and removes only the new session", async (path) => {
    await expect(confirm({ path })).rejects.toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: {
        code: "SECOND_FACTOR_REQUIRED",
        message: "Sign in with your password and a code",
      },
    });
    expect(stored).toEqual([OTHER_SESSION, FOREIGN_SESSION]);
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    "/sign-in/email",
    "/two-factor/verify-totp",
    "/two-factor/verify-backup-code",
    "/change-password",
    "/admin/impersonate-user",
  ])("answers true on %s and keeps every session", async (path) => {
    expect(await confirm({ path })).toBe(true);
    expect(stored).toEqual([NEW_SESSION, OTHER_SESSION, FOREIGN_SESSION]);
  });

  it("still answers SECOND_FACTOR_REQUIRED when the session cannot be removed, and logs that", async () => {
    removeSessions.mockRejectedValue(new Error("delete refused"));

    await expect(confirm({ path: "/magic-link/verify" })).rejects.toMatchObject(
      { status: "FORBIDDEN", body: { code: "SECOND_FACTOR_REQUIRED" } },
    );
    expect(logError.mock.calls).toEqual([
      [
        "[AUTH] refused session could not be removed",
        { sessionId: "session-new", error: new Error("delete refused") },
      ],
    ]);
  });
});

describe("confirmSecondFactorAfterInsert without the factor", () => {
  it.each([
    [false, "/magic-link/verify"],
    [null, "/magic-link/verify"],
    [false, "/sign-in/email"],
    [null, undefined],
  ])(
    "with twoFactorEnabled %s answers false on %s and keeps every session",
    async (twoFactorEnabled, path) => {
      readUser.mockResolvedValue({ twoFactorEnabled });

      expect(await confirm({ path })).toBe(false);
      expect(stored).toEqual([NEW_SESSION, OTHER_SESSION, FOREIGN_SESSION]);
    },
  );
});

describe("confirmSecondFactorAfterInsert when the factor cannot be read", () => {
  beforeEach(() => {
    readUser.mockRejectedValue(new Error("database down"));
  });

  it.each(["/sign-in/email", "/magic-link/verify", undefined])(
    "on %s passes the error on and removes only the new session",
    async (path) => {
      await expect(confirm({ path })).rejects.toThrow("database down");
      expect(stored).toEqual([OTHER_SESSION, FOREIGN_SESSION]);
      expect(logError).not.toHaveBeenCalled();
    },
  );

  it("passes the read error on when the session cannot be removed either, and logs the delete once", async () => {
    removeSessions.mockRejectedValue(new Error("delete refused"));

    await expect(confirm({ path: "/sign-in/email" })).rejects.toThrow(
      "database down",
    );
    expect(logError.mock.calls).toEqual([
      [
        "[AUTH] refused session could not be removed",
        { sessionId: "session-new", error: new Error("delete refused") },
      ],
    ]);
  });

  it("with the setting off answers false, needs no database and keeps every session", async () => {
    removeSessions.mockRejectedValue(new Error("delete refused"));

    expect(
      await confirm({ path: "/magic-link/verify", settingOn: false }),
    ).toBe(false);
    expect(stored).toEqual([NEW_SESSION, OTHER_SESSION, FOREIGN_SESSION]);
  });
});

describe("the new session of a password change", () => {
  function confirmAfterChange(input: { enabledAtStart: boolean }) {
    return insideEndpoint(
      {
        path: "/change-password",
        session: openSession({
          id: "session-other",
          userId: BASIA_ID,
          twoFactorEnabled: input.enabledAtStart,
        }),
      },
      (context) =>
        confirmSecondFactorAfterInsert({
          settingOn: true,
          path: "/change-password",
          userId: BASIA_ID,
          sessionId: "session-new",
          context,
        }),
    );
  }

  it("is removed and refused when the factor was turned on meanwhile", async () => {
    readUser.mockResolvedValue({ twoFactorEnabled: true });

    const { error } = await confirmAfterChange({ enabledAtStart: false });

    expect(error).toMatchObject(SESSION_EXPIRED);
    expect(stored).toEqual([OTHER_SESSION, FOREIGN_SESSION]);
  });

  it("takes over from the one that sent the request when the factor is as before", async () => {
    readUser.mockResolvedValue({ twoFactorEnabled: true });

    const { result } = await confirmAfterChange({ enabledAtStart: true });

    expect(result).toBe(true);
    expect(stored).toEqual([NEW_SESSION, FOREIGN_SESSION]);
  });
});
