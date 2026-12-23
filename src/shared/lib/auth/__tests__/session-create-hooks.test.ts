import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv, mockTrackServiceModeEntry } = vi.hoisted(() => ({
  mockPrisma: {
    session: { create: vi.fn() },
    member: { findFirst: vi.fn() },
    user: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findFirst: vi.fn(),
    },
    organization: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
  mockTrackServiceModeEntry: vi.fn(),
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));
vi.mock("@/features/organizations/services/service-mode-entry", () => ({
  trackServiceModeEntry: mockTrackServiceModeEntry,
}));

import { auth } from "../index";
import { withImpersonationStart } from "../impersonation-start-scope";

beforeEach(() => {
  mockTrackServiceModeEntry.mockResolvedValue(undefined);
  mockPrisma.member.findFirst.mockResolvedValue({ organizationId: "org-1" });
  mockPrisma.user.findUnique.mockResolvedValue(null);
  mockPrisma.user.findUniqueOrThrow.mockResolvedValue(null);
  mockPrisma.user.findFirst.mockResolvedValue({ id: "user-1", banned: false });
  mockPrisma.session.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => data,
  );
});

describe("databaseHooks.session.create", () => {
  it("po zapisaniu sesji przekazuje ją z aktywną organizacją do trackServiceModeEntry", async () => {
    const context = await auth.$context;

    await context.internalAdapter.createSession("user-1");

    expect(mockTrackServiceModeEntry).toHaveBeenCalledTimes(1);
    expect(mockTrackServiceModeEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        activeOrganizationId: "org-1",
      }),
    );
  });

  it("hook after woła trackServiceModeEntry z dokładnie tą sesją, którą dostaje", async () => {
    const after = auth.options.databaseHooks?.session?.create?.after;
    const session = {
      id: "session-2",
      userId: "super-1",
      activeOrganizationId: "org-7",
      token: "t",
      expiresAt: new Date("2026-12-01T00:00:00.000Z"),
      createdAt: new Date("2026-11-01T00:00:00.000Z"),
      updatedAt: new Date("2026-11-01T00:00:00.000Z"),
    };

    await after?.(session);

    expect(mockTrackServiceModeEntry).toHaveBeenCalledTimes(1);
    expect(mockTrackServiceModeEntry).toHaveBeenCalledWith(session);
  });

  it("with auth.twoFactor off creates a session without reading the factor", async () => {
    mockPrisma.user.findUnique.mockRejectedValue(new Error("database down"));
    mockPrisma.user.findUniqueOrThrow.mockRejectedValue(
      new Error("database down"),
    );
    const context = await auth.$context;

    await expect(
      context.internalAdapter.createSession("user-1"),
    ).resolves.toMatchObject({ userId: "user-1" });
  });
});

type CreatedSessionData = {
  userId: string;
  impersonatedBy?: string | null;
  impersonationReason?: string | null;
};

function createdSessions(): CreatedSessionData[] {
  return mockPrisma.session.create.mock.calls.map(
    (call) => (call[0] as { data: CreatedSessionData }).data,
  );
}

async function startImpersonation(targetId: string, actorId: string) {
  const context = await auth.$context;
  return context.internalAdapter.createSession(
    targetId,
    true,
    { impersonatedBy: actorId },
    true,
  );
}

describe("databaseHooks.session.create.before: impersonation reason", () => {
  beforeEach(() => {
    mockPrisma.session.create.mockClear();
  });

  it("stores the reason of the open start scope on an impersonation session", async () => {
    await withImpersonationStart("TICKET-42", () =>
      startImpersonation("u-target", "u-super"),
    );

    expect(createdSessions()).toHaveLength(1);
    expect(createdSessions()[0]).toMatchObject({
      userId: "u-target",
      impersonatedBy: "u-super",
      impersonationReason: "TICKET-42",
    });
  });

  it("stores no reason on an impersonation session created without a scope", async () => {
    await startImpersonation("u-target", "u-super");

    expect(createdSessions()[0]?.impersonatedBy).toBe("u-super");
    expect(createdSessions()[0]?.impersonationReason ?? null).toBeNull();
  });

  it("stores no reason on a normal session even when a scope is open", async () => {
    const context = await auth.$context;

    await withImpersonationStart("TICKET-42", () =>
      context.internalAdapter.createSession("user-1"),
    );

    expect(createdSessions()[0]?.impersonatedBy ?? null).toBeNull();
    expect(createdSessions()[0]?.impersonationReason ?? null).toBeNull();
  });

  it("stores no reason on a normal sign-in session outside any scope", async () => {
    const context = await auth.$context;

    await context.internalAdapter.createSession("user-1");

    expect(createdSessions()[0]?.impersonationReason ?? null).toBeNull();
  });

  it("two concurrent starts store their own reasons on their own sessions", async () => {
    await Promise.all([
      withImpersonationStart("A", () => startImpersonation("u-a", "u-super")),
      withImpersonationStart("B", () => startImpersonation("u-b", "u-super")),
    ]);

    const byUser = Object.fromEntries(
      createdSessions().map((data) => [data.userId, data.impersonationReason]),
    );
    expect(byUser).toEqual({ "u-a": "A", "u-b": "B" });
  });

  it("declares impersonationReason as an optional string field that clients cannot set and responses do not return", () => {
    expect(auth.options.session?.additionalFields?.impersonationReason).toEqual(
      { type: "string", required: false, input: false, returned: false },
    );
  });
});

describe("databaseHooks.session.create.before: reason only with an impersonator", () => {
  async function runBefore(session: Record<string, unknown>) {
    const before = auth.options.databaseHooks?.session?.create?.before;
    const result = await withImpersonationStart("TICKET-42", async () =>
      before?.(session as never),
    );
    return (result as { data: { impersonationReason?: string | null } }).data;
  }

  it("impersonatedBy null inside an open scope gets no reason", async () => {
    const data = await runBefore({ userId: "user-1", impersonatedBy: null });

    expect(data.impersonationReason ?? null).toBeNull();
  });

  it("a session without the impersonatedBy key inside an open scope gets no reason", async () => {
    const data = await runBefore({ userId: "user-1" });

    expect(data.impersonationReason ?? null).toBeNull();
  });

  it("impersonatedBy set inside an open scope gets the reason", async () => {
    const data = await runBefore({
      userId: "user-1",
      impersonatedBy: "u-super",
    });

    expect(data.impersonationReason).toBe("TICKET-42");
  });
});
