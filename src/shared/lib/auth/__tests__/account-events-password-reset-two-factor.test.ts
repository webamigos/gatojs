import type { BetterAuthOptions } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockEnv,
  mockLogger,
  emitEvent,
  deleteSessions,
  deleteVerifications,
  store,
  settings,
} = vi.hoisted(() => {
  const deleteSessions = vi.fn();
  const deleteVerifications = vi.fn();
  return {
    settings: { auth: { twoFactor: true } },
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
  gatoConfig: settings,
  env: mockEnv,
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  signupFieldDefinitions: [],
  signupHandlers: [],
}));
vi.mock("@/gato.config", () => ({ default: settings }));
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

const SESSIONS_OF_ANNA = [
  [{ where: { OR: [{ userId: "u-1" }, { impersonatedBy: "u-1" }] } }],
];
const WAITING_SIGN_INS_OF_ANNA = [
  [{ where: { value: "u-1", identifier: { startsWith: "2fa-" } } }],
];
const RESET_EVENT = [
  { organizationId: null, actorUserId: "u-1", impersonatedBy: null },
  "account.password-changed",
  expect.objectContaining({ userId: "u-1", method: "reset" }),
];

function expectNoPersonalDataLogged(): void {
  const logged = JSON.stringify(mockLogger.error.mock.calls);
  expect(logged).not.toContain("Anna");
  expect(logged).not.toContain("anna@a.example");
}

describe("onPasswordReset with auth.twoFactor on", () => {
  it("ends the sessions, deletes the waiting sign-ins and emits the event", async () => {
    await passwordReset();

    expect(deleteSessions.mock.calls).toEqual(SESSIONS_OF_ANNA);
    expect(deleteVerifications.mock.calls).toEqual(WAITING_SIGN_INS_OF_ANNA);
    expect(emitEvent.mock.calls).toEqual([RESET_EVENT]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("deletes the waiting sign-ins, emits the event and resolves when the sessions cannot be deleted", async () => {
    const boom = new Error("sessions down");
    deleteSessions.mockRejectedValueOnce(boom);

    await expect(passwordReset()).resolves.toBeUndefined();

    expect(deleteVerifications.mock.calls).toEqual(WAITING_SIGN_INS_OF_ANNA);
    expect(emitEvent.mock.calls).toEqual([RESET_EVENT]);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        expect.any(String),
        expect.objectContaining({ userId: "u-1", error: boom }),
      ],
    ]);
    expectNoPersonalDataLogged();
  });

  it("ends the sessions, emits the event and resolves when the waiting sign-ins cannot be deleted", async () => {
    const boom = new Error("verifications down");
    deleteVerifications.mockRejectedValueOnce(boom);

    await expect(passwordReset()).resolves.toBeUndefined();

    expect(deleteSessions.mock.calls).toEqual(SESSIONS_OF_ANNA);
    expect(emitEvent.mock.calls).toEqual([RESET_EVENT]);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        expect.any(String),
        expect.objectContaining({ userId: "u-1", error: boom }),
      ],
    ]);
    expectNoPersonalDataLogged();
  });

  it("ends the sessions and deletes the waiting sign-ins when the emit fails", async () => {
    emitEvent.mockRejectedValueOnce(new Error("bus down"));

    await expect(passwordReset()).resolves.toBeUndefined();

    expect(deleteSessions.mock.calls).toEqual(SESSIONS_OF_ANNA);
    expect(deleteVerifications.mock.calls).toEqual(WAITING_SIGN_INS_OF_ANNA);
  });
});

describe("a deleted verification row", () => {
  it("has no clean-up of its own", () => {
    const options = auth.options as BetterAuthOptions;

    expect(options.databaseHooks?.verification?.delete?.after).toBeUndefined();
  });
});
