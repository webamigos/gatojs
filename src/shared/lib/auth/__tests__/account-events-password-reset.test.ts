import type { BetterAuthOptions } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockEnv, mockLogger, emitEvent } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  emitEvent: vi.fn(),
}));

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
vi.mock("@/shared/lib/prisma", () => ({ prisma: {}, authPrisma: {} }));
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
});
