// @vitest-environment node
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogger, emitEvent } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  emitEvent: vi.fn(),
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/events/emit-event", () => ({ emitEvent }));

import { eventsPlugin } from "../events-plugin";
import { profileRulesPlugin } from "../profile-rules-plugin";

const ORIGIN = "http://localhost:3000";
const OLD_PASSWORD = "old-pass-1";
const NEW_PASSWORD = "new-pass-123";
const IMAGE = "https://cdn.example.com/a.png";

type MemoryRow = Record<string, unknown>;
type MemoryDb = Record<string, MemoryRow[]>;

const nicknamePlugin = {
  id: "test-nickname",
  hooks: {
    before: [
      {
        matcher: (context: { path?: string }) =>
          context.path === "/update-user",
        handler: createAuthMiddleware(async (ctx) => ({
          context: {
            body: { ...(ctx.body as MemoryRow), nickname: "Annie" },
          },
        })),
      },
    ],
  },
};

const bioPlugin = {
  id: "test-bio",
  schema: {
    user: { fields: { bio: { type: "string", required: false, input: true } } },
  },
};

const lockedNicknamePlugin = {
  id: "test-locked-nickname",
  schema: {
    user: {
      fields: { nickname: { type: "string", required: false, input: false } },
    },
  },
};

function sessionEndingPlugin(db: MemoryDb, path: string) {
  return {
    id: "test-session-ending",
    hooks: {
      after: [
        {
          matcher: (context: { path?: string }) => context.path === path,
          handler: createAuthMiddleware(async (ctx) => {
            db.session?.splice(0);
            ctx.context.session = null;
          }),
        },
      ],
    },
  };
}

function buildAuth(
  db: MemoryDb,
  extraPlugins: unknown[] = [],
  firstPlugins: unknown[] = [],
) {
  return betterAuth({
    database: memoryAdapter(db),
    secret: "account-events-secret-".padEnd(48, "x"),
    baseURL: ORIGIN,
    emailAndPassword: { enabled: true },
    user: {
      additionalFields: {
        nickname: { type: "string", required: false, input: true },
        tier: { type: "string", required: false, input: false },
      },
    },
    plugins: [
      ...firstPlugins,
      admin(),
      eventsPlugin,
      ...extraPlugins,
      profileRulesPlugin,
    ] as never[],
  });
}

type TestAuth = ReturnType<typeof buildAuth>;

let db: MemoryDb;
let auth: TestAuth;
let userId: string;
let headers: Headers;

async function signUpAnn(instance: TestAuth): Promise<Headers> {
  const result = await instance.api.signUpEmail({
    body: { name: "Ann", email: "ann@example.com", password: OLD_PASSWORD },
    returnHeaders: true,
  });
  const cookie = (result.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  return new Headers({ cookie });
}

function updateUser(
  body: MemoryRow,
  requestHeaders: Headers = headers,
): Promise<unknown> {
  return auth.api.updateUser({
    body: body as never,
    headers: requestHeaders,
  });
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

function profileUpdated(
  fields: string[],
  impersonatedBy: string | null = null,
) {
  return [
    { organizationId: null, actorUserId: userId, impersonatedBy },
    "account.profile-updated",
    { userId, fields },
  ];
}

function passwordChanged(
  otherSessionsRevoked: boolean,
  impersonatedBy: string | null = null,
) {
  return [
    { organizationId: null, actorUserId: userId, impersonatedBy },
    "account.password-changed",
    { userId, method: "change", otherSessionsRevoked },
  ];
}

beforeEach(async () => {
  emitEvent.mockReset();
  emitEvent.mockResolvedValue(undefined);
  mockLogger.error.mockReset();
  db = { user: [], session: [], account: [], verification: [] };
  auth = buildAuth(db);
  headers = await signUpAnn(auth);
  userId = String(db.user[0]?.id);
  emitEvent.mockClear();
});

describe("eventsPlugin on /update-user", () => {
  it("emits one account.profile-updated with the user as actor and subject", async () => {
    expect(await updateUser({ name: "Anna" })).toEqual({ status: true });

    expect(emitEvent.mock.calls).toEqual([profileUpdated(["name"])]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("emits for a write of the name the user already has", async () => {
    await updateUser({ name: "Ann" });

    expect(emitEvent.mock.calls).toEqual([profileUpdated(["name"])]);
  });

  it("emits once per write for two identical writes", async () => {
    await updateUser({ name: "Anna" });
    await updateUser({ name: "Anna" });

    expect(emitEvent.mock.calls).toEqual([
      profileUpdated(["name"]),
      profileUpdated(["name"]),
    ]);
  });

  it("lists image and name sorted", async () => {
    await updateUser({ name: "Ann", image: IMAGE });

    expect(emitEvent.mock.calls).toEqual([profileUpdated(["image", "name"])]);
  });

  it("lists image when the photo is removed", async () => {
    await updateUser({ image: null });

    expect(emitEvent.mock.calls).toEqual([profileUpdated(["image"])]);
  });

  it("names the impersonating admin in the origin and keeps the user as actor", async () => {
    for (const session of db.session) {
      session.impersonatedBy = "a-1";
    }

    await updateUser({ name: "Anna" });

    expect(emitEvent.mock.calls).toEqual([profileUpdated(["name"], "a-1")]);
  });

  it("leaves out a body key that is not a user field", async () => {
    await updateUser({ name: "Ann", foo: "x" });

    expect(emitEvent.mock.calls).toEqual([profileUpdated(["name"])]);
  });

  it("lists a declared additional field", async () => {
    await updateUser({ nickname: "Annie" });

    expect(db.user[0]?.nickname).toBe("Annie");
    expect(emitEvent.mock.calls).toEqual([profileUpdated(["nickname"])]);
  });

  it.each([
    ["an additional field with input: false", { tier: "" }],
    ["an admin plugin field with input: false", { banned: false }],
  ])("leaves out %s", async (_label, extra) => {
    await updateUser({ name: "Ann", ...extra });

    expect(emitEvent.mock.calls).toEqual([profileUpdated(["name"])]);
  });

  it.each([
    ["createdAt", { createdAt: "2020-01-01T00:00:00.000Z" }],
    ["updatedAt", { updatedAt: "2020-01-01T00:00:00.000Z" }],
    ["an empty email", { email: "" }],
  ])(
    "leaves out %s, a core column /update-user accepts in the body and never writes",
    async (_label, extra) => {
      expect(await updateUser({ name: "Anna", ...extra })).toEqual({
        status: true,
      });

      expect(db.user[0]?.email).toBe("ann@example.com");
      expect(emitEvent.mock.calls).toEqual([profileUpdated(["name"])]);
    },
  );

  it("lists a user field declared by a plugin", async () => {
    auth = buildAuth(db, [bioPlugin]);

    expect(await updateUser({ bio: "x" })).toEqual({ status: true });

    expect(db.user[0]?.bio).toBe("x");
    expect(emitEvent.mock.calls).toEqual([profileUpdated(["bio"])]);
  });

  it("leaves out an additional field that a plugin redeclares with input: false", async () => {
    auth = buildAuth(db, [lockedNicknamePlugin]);

    expect(await updateUser({ name: "Anna", nickname: "" })).toEqual({
      status: true,
    });

    expect(db.user[0]?.name).toBe("Anna");
    expect(db.user[0]?.nickname).toBeUndefined();
    expect(emitEvent.mock.calls).toEqual([profileUpdated(["name"])]);
  });

  it("emits nothing when a value is refused for a field a plugin redeclares with input: false", async () => {
    auth = buildAuth(db, [lockedNicknamePlugin]);

    const error = await rejection(
      updateUser({ name: "Anna", nickname: "Annie" }),
    );

    expect(error).toMatchObject({
      statusCode: 400,
      body: { code: "FIELD_NOT_ALLOWED" },
    });
    expect(db.user[0]?.name).toBe("Ann");
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it("emits nothing for a successful call whose only accepted field is undefined", async () => {
    await updateUser({ nickname: "Annie" });
    emitEvent.mockClear();

    expect(await updateUser({ nickname: undefined })).toEqual({ status: true });

    expect(db.user[0]?.nickname).toBe("Annie");
    expect(emitEvent).not.toHaveBeenCalled();
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("reads the final body, after the before hooks of module plugins", async () => {
    auth = buildAuth(db, [nicknamePlugin]);

    await updateUser({ name: "Anna" });

    expect(db.user[0]?.nickname).toBe("Annie");
    expect(emitEvent.mock.calls).toEqual([
      profileUpdated(["name", "nickname"]),
    ]);
  });

  it.each([
    ["INVALID_NAME", { name: "a".repeat(101) }],
    ["INVALID_IMAGE", { image: "javascript:alert(1)" }],
    ["FIELD_NOT_ALLOWED", { name: "Anna", tier: "gold" }],
  ])("emits nothing for a write refused with %s", async (code, body) => {
    const error = await rejection(updateUser(body));

    expect(error).toMatchObject({ statusCode: 400, body: { code } });
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it("emits nothing when there are no fields to update", async () => {
    const error = await rejection(updateUser({ foo: "x" }));

    expect(error).toMatchObject({
      statusCode: 400,
      body: { message: "No fields to update" },
    });
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it("emits nothing without a session", async () => {
    const error = await rejection(updateUser({ name: "Anna" }, new Headers()));

    expect(error).toMatchObject({ statusCode: 401 });
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it("emits nothing and logs no error when the session is gone after the write", async () => {
    auth = buildAuth(db, [], [sessionEndingPlugin(db, "/update-user")]);

    expect(await updateUser({ name: "Anna" })).toEqual({ status: true });

    expect(db.session).toEqual([]);
    expect(db.user[0]?.name).toBe("Anna");
    expect(emitEvent).not.toHaveBeenCalled();
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("keeps the update when the emit fails and logs the user id without the name", async () => {
    // WHY: a random user id can hold the letters of a short name, but never a space.
    const name = "Anna Nowak";
    const boom = new Error("bus down");
    emitEvent.mockRejectedValueOnce(boom);

    expect(await updateUser({ name })).toEqual({ status: true });

    expect(db.user[0]?.name).toBe("Anna Nowak");
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: "/update-user",
          event: "account.profile-updated",
          userId,
          error: boom,
        },
      ],
    ]);
    expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain(name);
  });
});

describe("eventsPlugin on /change-password", () => {
  function changePassword(
    extra: { revokeOtherSessions?: boolean },
    currentPassword: string = OLD_PASSWORD,
    newPassword: string = NEW_PASSWORD,
  ): Promise<unknown> {
    return auth.api.changePassword({
      body: { currentPassword, newPassword, ...extra },
      headers,
    });
  }

  it("emits account.password-changed with otherSessionsRevoked true when the other sessions are revoked", async () => {
    await changePassword({ revokeOtherSessions: true });

    expect(emitEvent.mock.calls).toEqual([passwordChanged(true)]);
  });

  it.each([
    ["false", { revokeOtherSessions: false }],
    ["missing", {}],
  ])(
    "emits otherSessionsRevoked false when revokeOtherSessions is %s",
    async (_label, extra) => {
      await changePassword(extra);

      expect(emitEvent.mock.calls).toEqual([passwordChanged(false)]);
    },
  );

  it.each([
    ["kept", {}, false],
    ["revoked", { revokeOtherSessions: true }, true],
  ])(
    "names the impersonating admin in the origin when the other sessions are %s",
    async (_label, extra, otherSessionsRevoked) => {
      for (const session of db.session) {
        session.impersonatedBy = "a-1";
      }

      await changePassword(extra);

      expect(emitEvent.mock.calls).toEqual([
        passwordChanged(otherSessionsRevoked, "a-1"),
      ]);
    },
  );

  it("emits without an impersonator when the session is gone after the change", async () => {
    auth = buildAuth(db, [], [sessionEndingPlugin(db, "/change-password")]);

    await changePassword({});

    expect(db.session).toEqual([]);
    expect(emitEvent.mock.calls).toEqual([passwordChanged(false, null)]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("emits nothing for a wrong current password", async () => {
    const error = await rejection(
      changePassword({ revokeOtherSessions: true }, "not-the-password"),
    );

    expect(error).toMatchObject({
      statusCode: 400,
      body: { code: "INVALID_PASSWORD" },
    });
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it("emits nothing for a new password that is too short", async () => {
    const error = await rejection(
      changePassword({ revokeOtherSessions: true }, OLD_PASSWORD, "short"),
    );

    expect(error).toMatchObject({
      statusCode: 400,
      body: { code: "PASSWORD_TOO_SHORT" },
    });
    expect(emitEvent).not.toHaveBeenCalled();
  });

  it("keeps the change when the emit fails and logs neither password", async () => {
    const boom = new Error("bus down");
    emitEvent.mockRejectedValueOnce(boom);

    expect(await changePassword({ revokeOtherSessions: true })).toMatchObject({
      user: { id: userId },
    });

    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: "/change-password",
          event: "account.password-changed",
          userId,
          error: boom,
        },
      ],
    ]);
    const logged = JSON.stringify(mockLogger.error.mock.calls);
    expect(logged).not.toContain(OLD_PASSWORD);
    expect(logged).not.toContain(NEW_PASSWORD);
  });
});
