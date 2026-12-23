import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockEnv,
  mockTrackServiceModeEntry,
  emitEvent,
  mockLogger,
} = vi.hoisted(() => ({
  mockPrisma: {
    session: { create: vi.fn() },
    member: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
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
  emitEvent: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/events/emit-event", () => ({ emitEvent }));
vi.mock("@/features/organizations/services/service-mode-entry", () => ({
  trackServiceModeEntry: mockTrackServiceModeEntry,
}));

import { auth } from "../index";
import { withImpersonationStart } from "../impersonation-start-scope";

function impersonationSession(overrides: Record<string, unknown> = {}) {
  return {
    id: "s-1",
    userId: "u-target",
    token: "t",
    impersonatedBy: "u-super",
    impersonationReason: "TICKET-42",
    activeOrganizationId: "org-a",
    createdAt: new Date("2026-12-13T10:00:00.000Z"),
    updatedAt: new Date("2026-12-13T10:00:00.000Z"),
    expiresAt: new Date("2026-12-13T10:30:00.000Z"),
    ...overrides,
  };
}

async function runAfter(session: Record<string, unknown>) {
  const after = auth.options.databaseHooks?.session?.create?.after;
  await after?.(session as never);
}

function infoLines(message: string) {
  return mockLogger.info.mock.calls.filter((call) => call[0] === message);
}

beforeEach(() => {
  vi.clearAllMocks();
  emitEvent.mockResolvedValue(undefined);
  mockTrackServiceModeEntry.mockResolvedValue(undefined);
  const membership = { id: "m-1", organizationId: "org-a", userId: "u-super" };
  mockPrisma.member.findFirst.mockResolvedValue(membership);
  mockPrisma.member.findUnique.mockResolvedValue(membership);
  mockPrisma.member.findMany.mockResolvedValue([membership]);
  mockPrisma.member.count.mockResolvedValue(1);
  mockPrisma.user.findFirst.mockResolvedValue({
    id: "u-target",
    banned: false,
  });
  mockPrisma.session.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => data,
  );
});

describe("databaseHooks.session.create.after for impersonation sessions", () => {
  it("emits users.impersonation-started once with the actor, organization, target, reason and expiry", async () => {
    await runAfter(impersonationSession());

    expect(emitEvent).toHaveBeenCalledTimes(1);
    const [origin, name, payload] = emitEvent.mock.calls[0] ?? [];
    expect(name).toBe("users.impersonation-started");
    expect(origin).toMatchObject({
      organizationId: "org-a",
      actorUserId: "u-super",
    });
    expect(payload).toEqual({
      targetUserId: "u-target",
      reason: "TICKET-42",
      sessionId: "s-1",
      expiresAt: "2026-12-13T10:30:00.000Z",
    });
  });

  it("writes the [AUTH] impersonation started line with ids and without the reason", async () => {
    await runAfter(impersonationSession());

    const lines = infoLines("[AUTH] impersonation started");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.[1]).toEqual({
      actorUserId: "u-super",
      targetUserId: "u-target",
      organizationId: "org-a",
    });
    expect(JSON.stringify(mockLogger.info.mock.calls)).not.toContain(
      "TICKET-42",
    );
  });

  it("keeps recording service mode entry for the session", async () => {
    const session = impersonationSession();

    await runAfter(session);

    expect(mockTrackServiceModeEntry).toHaveBeenCalledTimes(1);
    expect(mockTrackServiceModeEntry).toHaveBeenCalledWith(session);
  });

  it("emits nothing and logs an error for a session without an active organization", async () => {
    await runAfter(impersonationSession({ activeOrganizationId: null }));

    expect(emitEvent).not.toHaveBeenCalled();
    expect(infoLines("[AUTH] impersonation started")).toHaveLength(0);
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it.each([
    ["null impersonatedBy", { impersonatedBy: null }],
    ["no impersonatedBy key", { impersonatedBy: undefined }],
    ["an empty impersonatedBy", { impersonatedBy: "" }],
  ])("emits nothing for a session with %s", async (_label, overrides) => {
    await runAfter(impersonationSession(overrides));

    expect(emitEvent).not.toHaveBeenCalled();
    expect(infoLines("[AUTH] impersonation started")).toHaveLength(0);
    expect(mockTrackServiceModeEntry).toHaveBeenCalledTimes(1);
  });

  it("a failing emitEvent is logged and does not throw out of the hook", async () => {
    emitEvent.mockRejectedValue(new Error("bus down"));

    await expect(runAfter(impersonationSession())).resolves.toBeUndefined();

    expect(mockLogger.error).toHaveBeenCalled();
    expect(mockTrackServiceModeEntry).toHaveBeenCalledTimes(1);
  });
});

describe("session creation through the adapter", () => {
  async function createSession(userId: string, impersonatedBy: string | null) {
    const context = await auth.$context;
    return impersonatedBy === null
      ? context.internalAdapter.createSession(userId)
      : context.internalAdapter.createSession(
          userId,
          true,
          { impersonatedBy },
          true,
        );
  }

  it("an impersonation session started in a scope emits exactly one started event carrying the scope's reason", async () => {
    mockPrisma.member.findFirst.mockResolvedValue({
      id: "m-1",
      organizationId: "org-a",
      userId: "u-target",
    });

    await withImpersonationStart("TICKET-42", () =>
      createSession("u-target", "u-super"),
    );

    expect(emitEvent).toHaveBeenCalledTimes(1);
    const [origin, name, payload] = emitEvent.mock.calls[0] ?? [];
    expect(name).toBe("users.impersonation-started");
    expect(origin).toMatchObject({ actorUserId: "u-super" });
    expect(payload).toMatchObject({
      targetUserId: "u-target",
      reason: "TICKET-42",
    });
  });

  it("a normal sign-in session emits nothing", async () => {
    await createSession("user-1", null);

    expect(emitEvent).not.toHaveBeenCalled();
    expect(infoLines("[AUTH] impersonation started")).toHaveLength(0);
  });

  it("a normal session created inside an open scope emits nothing", async () => {
    await withImpersonationStart("TICKET-42", () =>
      createSession("user-1", null),
    );

    expect(emitEvent).not.toHaveBeenCalled();
  });
});
