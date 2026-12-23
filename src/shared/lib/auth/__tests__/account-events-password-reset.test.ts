import type { BetterAuthOptions } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockEnv,
  mockLogger,
  emitEvent,
  deleteSessions,
  deleteVerifications,
  store,
} = vi.hoisted(() => {
  const deleteSessions = vi.fn();
  const deleteVerifications = vi.fn();
  return {
    deleteSessions,
    deleteVerifications,
    store: {
      session: { deleteMany: deleteSessions },
      verification: { deleteMany: deleteVerifications },
    },
    mockEnv: {
      BETTER_AUTH_SECRET: "s".repeat(32),
      APP_URL: "http://localhost:3000",
      AUTH_PUBLIC_SIGNUP: false,
      MULTI_ORG: false,
      ADMIN_IMPERSONATION: false,
    },
    mockLogger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    emitEvent: vi.fn(),
  };
});

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  env: mockEnv,
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  signupFieldDefinitions: [],
  signupHandlers: [],
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: store, authPrisma: store }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/events/emit-event", () => ({ emitEvent }));

import { auth } from "../index";

const USER = {
  id: "u-1",
  name: "Anna",
  email: "anna@a.example",
  emailVerified: true,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

async function passwordReset(): Promise<void> {
  const options = auth.options as BetterAuthOptions;
  await options.emailAndPassword?.onPasswordReset?.({ user: USER });
}

beforeEach(() => {
  emitEvent.mockReset();
  emitEvent.mockResolvedValue(undefined);
  mockLogger.error.mockReset();
  deleteSessions.mockReset();
  deleteSessions.mockResolvedValue({ count: 0 });
  deleteVerifications.mockReset();
  deleteVerifications.mockResolvedValue({ count: 0 });
});

describe("onPasswordReset", () => {
  it("emits one account.password-changed with method reset and the user as actor", async () => {
    await passwordReset();

    expect(emitEvent.mock.calls).toEqual([
      [
        { organizationId: null, actorUserId: "u-1", impersonatedBy: null },
        "account.password-changed",
        { userId: "u-1", method: "reset", otherSessionsRevoked: true },
      ],
    ]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("resolves when the emit fails and logs the user id without the name or email", async () => {
    const boom = new Error("bus down");
    emitEvent.mockRejectedValueOnce(boom);

    await expect(passwordReset()).resolves.toBeUndefined();

    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: "/reset-password",
          event: "account.password-changed",
          userId: "u-1",
          error: boom,
        },
      ],
    ]);
    const logged = JSON.stringify(mockLogger.error.mock.calls);
    expect(logged).not.toContain("Anna");
    expect(logged).not.toContain("anna@a.example");
  });

  it("ends the user's sessions and the ones she opened as another user, and leaves verifications alone with the factor setting off", async () => {
    await passwordReset();

    expect(deleteSessions.mock.calls).toEqual([
      [{ where: { OR: [{ userId: "u-1" }, { impersonatedBy: "u-1" }] } }],
    ]);
    expect(deleteVerifications).not.toHaveBeenCalled();
  });

  it("ends the sessions when the emit fails", async () => {
    emitEvent.mockRejectedValueOnce(new Error("bus down"));

    await passwordReset();

    expect(deleteSessions.mock.calls).toEqual([
      [{ where: { OR: [{ userId: "u-1" }, { impersonatedBy: "u-1" }] } }],
    ]);
  });

  it("resolves, emits the event and logs the user id without the name or email when the sessions cannot be deleted", async () => {
    const boom = new Error("database down");
    deleteSessions.mockRejectedValueOnce(boom);

    await expect(passwordReset()).resolves.toBeUndefined();

    expect(emitEvent.mock.calls).toEqual([
      [
        { organizationId: null, actorUserId: "u-1", impersonatedBy: null },
        "account.password-changed",
        expect.objectContaining({ userId: "u-1", method: "reset" }),
      ],
    ]);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        expect.any(String),
        expect.objectContaining({ userId: "u-1", error: boom }),
      ],
    ]);
    const logged = JSON.stringify(mockLogger.error.mock.calls);
    expect(logged).not.toContain("Anna");
    expect(logged).not.toContain("anna@a.example");
  });
});
