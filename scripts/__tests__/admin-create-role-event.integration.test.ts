import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { otherEvents } = vi.hoisted(() => ({ otherEvents: [] as string[] }));

vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  const registry = queuedProbeRegistry({
    module: "users",
    declared: {},
    subscribedTo: ["users.role-changed"],
    subjectField: "userId",
    jobScope: "system",
  });
  const recordName = (name: string) => ({
    id: `census.${name}`,
    run: () => {
      otherEvents.push(name);
    },
  });
  return {
    ...registry,
    moduleSetups: [],
    moduleSubscribers: [
      ...registry.moduleSubscribers,
      {
        module: "census",
        value: {
          "auth.signed-up": recordName("auth.signed-up"),
          "users.invited": recordName("users.invited"),
          "users.invitation-accepted": recordName("users.invitation-accepted"),
          "account.profile-updated": recordName("account.profile-updated"),
          "account.password-changed": recordName("account.password-changed"),
          "organizations.created": recordName("organizations.created"),
          "organizations.member-added": recordName(
            "organizations.member-added",
          ),
        },
      },
    ],
  };
});

import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
  writingTransaction,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { adminCreate, type AdminCreateOptions } from "../lib/admin-create";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

function run(options: Partial<AdminCreateOptions> = {}) {
  return adminCreate({
    email: "anna@example.com",
    password: "password-1234",
    yes: true,
    interactive: false,
    confirm: async () => false,
    ...options,
  });
}

async function roleOf(email: string): Promise<string> {
  const { role } = await prisma.user.findUniqueOrThrow({ where: { email } });
  return role;
}

async function createAnna(role: "user" | "admin" | "superadmin") {
  const anna = await createUser({ email: "anna@example.com", role });
  await createOrganization({
    name: "Acme",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: anna.id, role: "owner" }],
  });
  return anna;
}

beforeEach(async () => {
  otherEvents.length = 0;
  queuedProbe.reset();
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)("adminCreate role event", () => {
  it("commits one outbox row in the transaction that raised the role and delivers one users.role-changed without an actor", async () => {
    const anna = await createAnna("user");

    await run({ role: "superadmin" });

    expect(await roleOf("anna@example.com")).toBe("superadmin");
    const rows = await outboxRows();
    expect(rows).toEqual([
      {
        organizationId: null,
        payload: { subject: anna.id },
        transaction: expect.stringMatching(/^[0-9]+$/),
      },
    ]);
    expect(rows[0]?.transaction).toBe(
      await writingTransaction("users", anna.id),
    );
    expect(queuedProbe.delivered).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.role-changed",
        scope: "user",
        organizationId: null,
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          userId: anna.id,
          previousRole: "user",
          role: "superadmin",
        },
      },
    ]);
    expect(otherEvents).toEqual([]);
  });

  it("a failure after the outbox insert keeps the role and leaves no outbox row or event", async () => {
    await createAnna("user");
    queuedProbe.failAfterInsert = true;

    await expect(run({ role: "superadmin" })).rejects.toThrow(
      "failed after the outbox insert",
    );

    expect(queuedProbe.inserted).toBe(1);
    expect(await roleOf("anna@example.com")).toBe("user");
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });

  it("a second identical run adds no second outbox row or event", async () => {
    await createAnna("user");

    await run();
    await run();

    expect(await outboxRows()).toHaveLength(1);
    expect(queuedProbe.delivered).toHaveLength(1);
  });

  it("a run asking a superadmin for admin leaves the role, the outbox and the subscribers alone", async () => {
    await createAnna("superadmin");

    await run({ role: "admin" });

    expect(await roleOf("anna@example.com")).toBe("superadmin");
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });

  it("a declined prompt leaves the role, the outbox and the subscribers alone", async () => {
    await createAnna("user");

    await expect(run({ yes: false })).rejects.toThrow("Aborted");

    expect(await roleOf("anna@example.com")).toBe("user");
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });

  it("an account that became superadmin while the prompt was open is not lowered to admin and emits nothing", async () => {
    const anna = await createAnna("user");

    await run({
      role: "admin",
      yes: false,
      confirm: async () => {
        await prisma.user.update({
          where: { id: anna.id },
          data: { role: "superadmin" },
        });
        return true;
      },
    }).catch(() => undefined);

    expect(await roleOf("anna@example.com")).toBe("superadmin");
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });

  it("a new account with the first organization emits only organizations.created", async () => {
    await run({ role: "superadmin" });

    expect(await roleOf("anna@example.com")).toBe("superadmin");
    expect(otherEvents).toEqual(["organizations.created"]);
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });

  it("a new account joining the existing organization emits only organizations.member-added", async () => {
    await createOrganization({
      name: "Acme",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [],
    });

    await run();

    expect(await roleOf("anna@example.com")).toBe("admin");
    expect(otherEvents).toEqual(["organizations.member-added"]);
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });
});
