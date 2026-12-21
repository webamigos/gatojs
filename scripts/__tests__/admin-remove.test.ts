import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockApplyRemove, removedEvents, audited } = vi.hoisted(
  () => ({
    mockApplyRemove: vi.fn(),
    removedEvents: [] as unknown[],
    audited: [] as unknown[],
    mockPrisma: {
      member: { findMany: vi.fn() },
      user: { findUnique: vi.fn(), deleteMany: vi.fn() },
      session: { deleteMany: vi.fn() },
      $transaction: vi.fn(),
    },
  }),
);

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/features/users/services/commands/account-write", () => ({
  applyRemove: mockApplyRemove,
}));
vi.mock("@/features/users/services/commands/has-secondary-storage", () => ({
  hasSecondaryStorage: async () => false,
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [
    async (entry: unknown) => {
      audited.push(entry);
    },
  ],
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.removed": {
          id: "probe.removed",
          run: (event: unknown) => {
            removedEvents.push(event);
          },
        },
      },
    },
  ],
  moduleCommandHooks: [],
}));

import {
  AdminRemoveError,
  adminRemove,
  parseAdminRemoveArgs,
} from "../lib/admin-remove";

describe("parseAdminRemoveArgs", () => {
  it("reads the email and defaults yes to false", () => {
    expect(parseAdminRemoveArgs(["--email", "old@example.com"])).toEqual({
      email: "old@example.com",
      yes: false,
    });
  });

  it("reads --yes", () => {
    expect(
      parseAdminRemoveArgs(["--email", "old@example.com", "--yes"]),
    ).toEqual({ email: "old@example.com", yes: true });
  });

  it("rejects a missing --email", () => {
    expect(() => parseAdminRemoveArgs(["--yes"])).toThrow("Pass --email");
  });

  it("rejects an empty --email", () => {
    expect(() => parseAdminRemoveArgs(["--email", ""])).toThrow("Pass --email");
  });

  test.prop([fc.emailAddress()])(
    "returns the given email unchanged and never turns yes on by itself",
    (email) => {
      fc.pre(!email.startsWith("-"));
      expect(parseAdminRemoveArgs(["--email", email])).toEqual({
        email,
        yes: false,
      });
    },
  );
});

describe("adminRemove before touching data", () => {
  beforeEach(() => {
    mockPrisma.user.findUnique.mockReset();
    mockPrisma.$transaction.mockReset();
    mockPrisma.user.deleteMany.mockReset();
  });

  it("fails with 'No user with email <email>' for an unknown email without asking", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    const confirm = vi.fn(async () => true);
    const error = await adminRemove({
      email: "ghost@example.com",
      yes: false,
      confirm,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminRemoveError);
    expect((error as Error).message).toBe(
      "No user with email ghost@example.com",
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("looks the user up by the lower-cased email", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    await adminRemove({
      email: "Ghost@Example.COM",
      yes: true,
      confirm: async () => true,
    }).catch(() => undefined);
    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: "ghost@example.com" } }),
    );
  });

  it("asks for confirmation naming the email and removes nothing when declined", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "old@example.com",
      role: "superadmin",
    });
    const confirm = vi.fn(async (_question: string) => false);
    const error = await adminRemove({
      email: "old@example.com",
      yes: false,
      confirm,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminRemoveError);
    expect((error as Error).name).toBe("AdminRemoveError");
    expect((error as Error).message).toBe("Aborted");
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0]).toContain("old@example.com");
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(mockPrisma.user.deleteMany).not.toHaveBeenCalled();
  });

  it("does not ask when yes is set", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    const confirm = vi.fn(async () => true);
    await adminRemove({
      email: "ghost@example.com",
      yes: true,
      confirm,
    }).catch(() => undefined);
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("adminRemove events", () => {
  beforeEach(() => {
    removedEvents.length = 0;
    audited.length = 0;
    mockPrisma.member.findMany.mockReset();
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "old@example.com",
      role: "user",
    });
  });

  it("emits one user-scoped users.removed for a user of two organizations and reads no memberships itself", async () => {
    mockApplyRemove.mockResolvedValue({
      outcome: "applied",
      organizationIds: ["org-a", "org-b"],
    });

    await adminRemove({
      email: "old@example.com",
      yes: true,
      confirm: async () => false,
    });

    expect(removedEvents).toEqual([
      {
        name: "users.removed",
        scope: "user",
        organizationId: null,
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "u1" },
      },
    ]);
    expect(mockPrisma.member.findMany).not.toHaveBeenCalled();
  });

  it("emits one users.removed for a user without any organization and audits nothing", async () => {
    mockApplyRemove.mockResolvedValue({
      outcome: "applied",
      organizationIds: [],
    });

    await adminRemove({
      email: "old@example.com",
      yes: true,
      confirm: async () => false,
    });

    expect(removedEvents).toEqual([
      {
        name: "users.removed",
        scope: "user",
        organizationId: null,
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "u1" },
      },
    ]);
    expect(audited).toEqual([]);
  });

  it("audits user.removed without an actor once in every organization the user belonged to", async () => {
    mockApplyRemove.mockResolvedValue({
      outcome: "applied",
      organizationIds: ["org-a", "org-b"],
    });

    await adminRemove({
      email: "old@example.com",
      yes: true,
      confirm: async () => false,
    });

    expect(audited).toHaveLength(2);
    expect(audited[0]).toMatchObject({
      organizationId: "org-a",
      actorUserId: null,
      action: "user.removed",
      entityType: "user",
      entityId: "u1",
    });
    expect(audited[1]).toMatchObject({
      organizationId: "org-b",
      actorUserId: null,
      action: "user.removed",
      entityType: "user",
      entityId: "u1",
    });
    expect(JSON.stringify(audited)).not.toContain("old@example.com");
  });

  it("emits and audits nothing when the removal is refused", async () => {
    mockApplyRemove.mockResolvedValue({
      outcome: "last-owner",
      organizationIds: [],
    });

    await expect(
      adminRemove({
        email: "old@example.com",
        yes: true,
        confirm: async () => false,
      }),
    ).rejects.toBeInstanceOf(AdminRemoveError);
    expect(removedEvents).toEqual([]);
    expect(audited).toEqual([]);
  });
});
