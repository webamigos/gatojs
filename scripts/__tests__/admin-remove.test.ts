import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockApplyRemove,
  mockEnqueue,
  removedEvents,
  audited,
  timeline,
} = vi.hoisted(() => ({
  mockApplyRemove: vi.fn(),
  mockEnqueue: vi.fn(),
  removedEvents: [] as unknown[],
  audited: [] as unknown[],
  timeline: [] as string[],
  mockPrisma: {
    member: { findMany: vi.fn() },
    user: { findUnique: vi.fn(), deleteMany: vi.fn() },
    session: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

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
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  return {
    gatoConfig: {},
    auditSinks: [
      async (entry: { organizationId: string }) => {
        timeline.push(`audit ${entry.organizationId}`);
        audited.push(entry);
      },
    ],
    moduleEvents: [],
    moduleSchedules: [],
    jobRuntimes: [{ enqueue: mockEnqueue }],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: "system",
            payload: z.object({ subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.removed": [
            {
              id: "probe.plain-removed",
              run: (event: unknown) => {
                timeline.push("plain subscriber");
                removedEvents.push(event);
              },
            },
            {
              id: "probe.queued-removed",
              queued: {
                job: "probe.record",
                payload: (event: { payload: { userId: string } }) => ({
                  subject: event.payload.userId,
                }),
              },
            },
          ],
        },
      },
    ],
    moduleCommandHooks: [],
  };
});

import {
  AdminRemoveError,
  adminRemove,
  parseAdminRemoveArgs,
} from "../lib/admin-remove";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const TX = { client: "removal-transaction" };

interface AppliedInput {
  onApplied?: (tx: unknown) => Promise<void>;
}

function removalCommits(organizationIds: string[]): void {
  mockApplyRemove.mockImplementation(async (input: AppliedInput) => {
    timeline.push("write");
    await input.onApplied?.(TX);
    timeline.push("commit");
    return { outcome: "applied", organizationIds };
  });
}

function removeOldUser(): Promise<void> {
  return adminRemove({
    email: "old@example.com",
    yes: true,
    confirm: async () => false,
  });
}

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
    timeline.length = 0;
    mockApplyRemove.mockReset();
    mockEnqueue.mockReset();
    mockEnqueue.mockImplementation(async () => {
      timeline.push("enqueue");
      return { outboxId: "o1", duplicate: false };
    });
    mockPrisma.member.findMany.mockReset();
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "old@example.com",
      role: "user",
    });
  });

  it("emits one user-scoped users.removed for a user of two organizations and reads no memberships itself", async () => {
    removalCommits(["org-a", "org-b"]);

    await removeOldUser();

    expect(removedEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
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
    removalCommits([]);

    await removeOldUser();

    expect(removedEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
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
    removalCommits(["org-a", "org-b"]);

    await removeOldUser();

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

  it("enqueues before the commit, audits every organization after it, then runs the plain subscriber", async () => {
    removalCommits(["org-a", "org-b"]);

    await removeOldUser();

    expect(timeline).toEqual([
      "write",
      "enqueue",
      "commit",
      "audit org-a",
      "audit org-b",
      "plain subscriber",
    ]);
  });

  it("enqueues one system job without an organization or an actor through the removal transaction", async () => {
    removalCommits(["org-a", "org-b"]);

    await removeOldUser();

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue.mock.calls[0]?.[0]).toMatchObject({
      job: "probe.record",
      organizationId: null,
      envelope: {
        organizationId: null,
        actorUserId: null,
        serviceMode: false,
        payload: { subject: "u1" },
      },
    });
    expect(mockEnqueue.mock.calls[0]?.[1]?.tx).toBe(TX);
  });

  it("a failing enqueue fails the removal before the commit, with no audit entry and no plain subscriber call", async () => {
    removalCommits(["org-a", "org-b"]);
    mockEnqueue.mockRejectedValue(new Error("outbox insert failed"));

    await expect(removeOldUser()).rejects.toThrow("outbox insert failed");

    expect(timeline).toEqual(["write"]);
    expect(removedEvents).toEqual([]);
    expect(audited).toEqual([]);
  });

  it("a commit that fails after the enqueue fails the removal, with no audit entry and no plain subscriber call", async () => {
    mockApplyRemove.mockImplementation(async (input: AppliedInput) => {
      await input.onApplied?.(TX);
      throw new Error("commit failed");
    });

    await expect(removeOldUser()).rejects.toThrow("commit failed");

    expect(timeline).toEqual(["enqueue"]);
    expect(removedEvents).toEqual([]);
    expect(audited).toEqual([]);
  });

  it.each(["last-admin", "last-owner", "lost-write"])(
    "enqueues, emits and audits nothing when the removal is refused with %s",
    async (outcome) => {
      mockApplyRemove.mockResolvedValue({ outcome, organizationIds: [] });

      await expect(removeOldUser()).rejects.toBeInstanceOf(AdminRemoveError);

      expect(timeline).toEqual([]);
      expect(removedEvents).toEqual([]);
      expect(audited).toEqual([]);
    },
  );

  it("enqueues, emits and audits nothing for an unknown user", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    await expect(removeOldUser()).rejects.toBeInstanceOf(AdminRemoveError);

    expect(mockApplyRemove).not.toHaveBeenCalled();
    expect(timeline).toEqual([]);
    expect(removedEvents).toEqual([]);
    expect(audited).toEqual([]);
  });
});
