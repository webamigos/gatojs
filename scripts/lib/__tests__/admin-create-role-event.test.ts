import { beforeEach, describe, expect, it, vi } from "vitest";

type UserRow = { id: string; email: string; name: string; role: string };
type UserWhere = { email?: string; id?: string; role?: string };

const {
  state,
  timeline,
  delivered,
  rootClient,
  txClient,
  mockEnqueue,
  mockCreateUser,
} = vi.hoisted(() => {
  const timeline: string[] = [];
  const delivered: unknown[] = [];
  const state = {
    users: [] as UserRow[],
    failRoleCommit: false,
    failOrganizationStep: false,
  };

  function find(where: UserWhere): UserRow | undefined {
    return state.users.find(
      (user) =>
        (user.id === where.id || user.email === where.email) &&
        (where.role === undefined || user.role === where.role),
    );
  }

  function client(writeLabel: string) {
    const write = async (input: {
      where: UserWhere;
      data: Partial<UserRow>;
    }) => {
      const user = find(input.where);
      if (user) {
        timeline.push(writeLabel);
        Object.assign(user, input.data);
      }
      return user;
    };
    return {
      user: {
        findUnique: vi.fn(async ({ where }: { where: UserWhere }) => {
          const user = find(where);
          return user ? { ...user } : null;
        }),
        update: vi.fn(write),
        updateMany: vi.fn(async (input: Parameters<typeof write>[0]) => ({
          count: (await write(input)) ? 1 : 0,
        })),
      },
      session: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      organization: {
        findFirst: vi.fn(async () => {
          if (state.failOrganizationStep) {
            throw new Error("organization read failed");
          }
          return { id: "org-1", name: "Acme", slug: "acme" };
        }),
      },
      member: {
        findFirst: vi.fn(async () => ({ id: "member-1" })),
      },
      $executeRaw: vi.fn(async () => 0),
      $queryRaw: vi.fn(async () => []),
    };
  }

  const txClient = client("write");
  const rootClient = {
    ...client("write outside a transaction"),
    $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => {
      const before = state.users.map((user) => ({ ...user }));
      const writesBefore = timeline.filter((step) => step === "write").length;
      try {
        const result = await run(txClient);
        const wrote =
          timeline.filter((step) => step === "write").length > writesBefore;
        if (wrote && state.failRoleCommit) {
          throw new Error("commit failed");
        }
        if (wrote) {
          timeline.push("commit");
        }
        return result;
      } catch (error) {
        state.users = before;
        throw error;
      }
    }),
  };
  return {
    state,
    timeline,
    delivered,
    rootClient,
    txClient,
    mockEnqueue: vi.fn(),
    mockCreateUser: vi.fn(),
  };
});

vi.mock("@/shared/lib/prisma", () => ({ prisma: rootClient }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { createUser: mockCreateUser } },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleEvents: [],
    moduleSchedules: [],
    moduleSetups: [],
    moduleCommandHooks: [],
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
          "users.role-changed": [
            {
              id: "probe.plain-role-changed",
              run: (event: unknown) => {
                timeline.push("plain subscriber");
                delivered.push(event);
              },
            },
            {
              id: "probe.queued-role-changed",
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
  };
});

import { adminCreate, type AdminCreateOptions } from "../admin-create";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

function storedAccount(role: string): void {
  state.users = [{ id: "u1", email: "anna@example.com", name: "Anna", role }];
}

function run(options: Partial<AdminCreateOptions> = {}) {
  return adminCreate({
    email: "anna@example.com",
    yes: true,
    interactive: true,
    confirm: async () => false,
    ...options,
  });
}

function storedRole(): string | undefined {
  return state.users[0]?.role;
}

beforeEach(() => {
  timeline.length = 0;
  delivered.length = 0;
  state.users = [];
  state.failRoleCommit = false;
  state.failOrganizationStep = false;
  mockEnqueue.mockReset();
  mockEnqueue.mockImplementation(async () => {
    timeline.push("enqueue");
    return { outboxId: "o1", duplicate: false };
  });
  mockCreateUser.mockReset();
  mockCreateUser.mockImplementation(
    async ({ body }: { body: { email: string; role: string } }) => {
      const user = {
        id: "u-new",
        email: body.email,
        name: "New",
        role: body.role,
      };
      state.users.push(user);
      return { user };
    },
  );
});

describe("adminCreate raising the role of an existing account", () => {
  it.each([
    ["user", "admin", "user"],
    ["user", "superadmin", "user"],
    ["admin", "superadmin", "admin"],
    ["user,admin", "superadmin", "admin"],
  ] as const)(
    "from %s to %s stores the role and emits one users.role-changed without an actor, with previousRole %s",
    async (stored, role, previousRole) => {
      storedAccount(stored);

      const result = await run({ role });

      expect(result).toMatchObject({ userId: "u1", createdUser: false });
      expect(storedRole()).toBe(role);
      expect(delivered).toEqual([
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "users.role-changed",
          scope: "user",
          organizationId: null,
          actorUserId: null,
          serviceMode: false,
          impersonatedBy: null,
          payload: { userId: "u1", previousRole, role },
        },
      ]);
    },
  );

  it("without a role option raises a user to admin and reports the role admin", async () => {
    storedAccount("user");

    await run();

    expect(delivered).toEqual([
      expect.objectContaining({
        payload: { userId: "u1", previousRole: "user", role: "admin" },
      }),
    ]);
  });

  it("emits one event after an accepted prompt", async () => {
    storedAccount("user");

    await run({ yes: false, confirm: async () => true });

    expect(storedRole()).toBe("admin");
    expect(delivered).toHaveLength(1);
  });

  it("enqueues before the commit of the role write and runs the plain subscriber after it", async () => {
    storedAccount("user");

    await run();

    expect(timeline).toEqual([
      "write",
      "enqueue",
      "commit",
      "plain subscriber",
    ]);
  });

  it("enqueues one system job without an organization or an actor through the transaction of the role write", async () => {
    storedAccount("user");

    await run();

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
    expect(mockEnqueue.mock.calls[0]?.[1]?.tx).toBe(txClient);
  });

  it("a failing enqueue fails the run, keeps the old role and delivers nothing", async () => {
    storedAccount("user");
    mockEnqueue.mockRejectedValue(new Error("outbox insert failed"));

    await expect(run({ role: "superadmin" })).rejects.toThrow(
      "outbox insert failed",
    );

    expect(storedRole()).toBe("user");
    expect(timeline).toEqual(["write"]);
    expect(delivered).toEqual([]);
  });

  it("a commit that fails after the enqueue fails the run, keeps the old role and delivers nothing", async () => {
    storedAccount("user");
    state.failRoleCommit = true;

    await expect(run({ role: "superadmin" })).rejects.toThrow("commit failed");

    expect(storedRole()).toBe("user");
    expect(timeline).toEqual(["write", "enqueue"]);
    expect(delivered).toEqual([]);
  });

  it("a later failure of the organization step still delivers the event of the committed role", async () => {
    storedAccount("user");
    state.failOrganizationStep = true;

    await expect(run()).rejects.toThrow("organization read failed");

    expect(storedRole()).toBe("admin");
    expect(delivered).toHaveLength(1);
  });
});

describe("adminCreate without a role change", () => {
  it.each([
    ["admin", "admin"],
    ["superadmin", "admin"],
    ["superadmin", "superadmin"],
    ["user,superadmin", "admin"],
  ] as const)(
    "an account with the role %s asked for %s keeps its role, with no write and no event",
    async (stored, role) => {
      storedAccount(stored);

      await run({ role });

      expect(storedRole()).toBe(stored);
      expect(timeline).toEqual([]);
      expect(delivered).toEqual([]);
    },
  );

  it("a declined prompt keeps the role, with no write and no event", async () => {
    storedAccount("user");

    await expect(
      run({ role: "superadmin", yes: false, confirm: async () => false }),
    ).rejects.toThrow("Aborted");

    expect(storedRole()).toBe("user");
    expect(timeline).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it("an unknown role is refused with no write and no event", async () => {
    storedAccount("user");

    await expect(
      run({ role: "root" as unknown as AdminCreateOptions["role"] }),
    ).rejects.toThrow("Unknown role: root (allowed: admin, superadmin)");

    expect(storedRole()).toBe("user");
    expect(timeline).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it.each(["admin", "superadmin"] as const)(
    "a new account created as %s emits no users.role-changed",
    async (role) => {
      const result = await run({ email: "new@example.com", role });

      expect(result).toMatchObject({ userId: "u-new", createdUser: true });
      expect(storedRole()).toBe(role);
      expect(timeline).toEqual([]);
      expect(delivered).toEqual([]);
    },
  );
});
