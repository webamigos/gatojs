import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";
import type { DomainEvent } from "@/shared/lib/events";

const { headerStore, domainEvents } = vi.hoisted(() => ({
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  domainEvents: [] as unknown[],
}));

vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  const record = (event: unknown) => {
    domainEvents.push(event);
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [],
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.banned": { id: "probe.banned", run: record },
          "users.unbanned": { id: "probe.unbanned", run: record },
        },
      },
    ],
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { applyBan, applyUnban } from "../account-write";
import { banUserCommand } from "../ban-user-command";
import { unbanUserCommand } from "../unban-user-command";
import { FAILURES, MESSAGES } from "./account-command-fixtures";
import { translationState } from "./users-translations-double";
import { testId } from "@/test/ids";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

type Ids = { id: string };

let world: {
  admin: Ids;
  superadmin: Ids;
  ownerB: Ids;
  target: Ids;
  otherAdmin: Ids;
  bystander: Ids;
  orgA: Ids;
  orgB: Ids;
  adminHeaders: Headers;
  superadminHeaders: Headers;
  ownerBHeaders: Headers;
};

async function headersFor(
  userId: string,
  activeOrganizationId: string,
): Promise<Headers> {
  const session = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function as<T>(headers: Headers, work: () => Promise<T>): Promise<T> {
  const store = headerStore.current;
  if (store === undefined) {
    throw new Error("header store missing");
  }
  return store.run(headers, work);
}

function confirmationFor(organizationId: string) {
  return { serviceModeConfirmed: true, organizationId };
}

async function userRow(id: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id },
    select: { banned: true, banReason: true, banExpires: true, role: true },
  });
}

async function sessionCount(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

async function suspend(
  userId: string,
  fields: { banReason?: string; banExpires?: Date | null } = {},
) {
  await prisma.user.update({
    where: { id: userId },
    data: {
      banned: true,
      banReason: fields.banReason ?? "earlier reason",
      banExpires: fields.banExpires ?? null,
    },
  });
}

async function restore(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { banned: false, banReason: null, banExpires: null },
  });
}

function accountActionLogs(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.filter(
    ([message]) => message === "[USERS] account action",
  );
}

beforeEach(async () => {
  vi.restoreAllMocks();
  domainEvents.length = 0;
  translationState.locale = "pl";
  translationState.reject = false;
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const ownerB = await createUser({ email: "owner@b.example" });
  const target = await createUser({ email: "target@b.example" });
  const otherAdmin = await createUser({
    email: "admin2@a.example",
    role: "admin",
  });
  const bystander = await createUser({ email: "bystander@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: otherAdmin.id, role: "admin" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: ownerB.id, role: "owner" },
      { userId: target.id, role: "member" },
      { userId: bystander.id, role: "member" },
    ],
  });
  world = {
    admin,
    superadmin,
    ownerB,
    target,
    otherAdmin,
    bystander,
    orgA,
    orgB,
    adminHeaders: await headersFor(admin.id, orgA.id),
    superadminHeaders: await headersFor(superadmin.id, orgA.id),
    ownerBHeaders: await headersFor(ownerB.id, orgB.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("users.ban on real Postgres", () => {
  it("bans for 7 days at a fixed time: row, sessions and the single event with the admin's origin", async () => {
    await createSession({
      userId: world.target.id,
      activeOrganizationId: world.orgB.id,
    });
    await createSession({
      userId: world.target.id,
      activeOrganizationId: world.orgA.id,
    });
    const bystanderSessions = await sessionCount(world.bystander.id);
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-04T10:00:00.000Z"),
    });

    try {
      const result = await as(world.adminHeaders, () =>
        banUserCommand({
          userId: world.target.id,
          reason: "chargeback abuse",
          duration: "7d",
        }),
      );

      expect(result).toEqual({
        success: true,
        data: {
          userId: world.target.id,
          banExpires: "2026-12-11T10:00:00.000Z",
        },
      });
    } finally {
      vi.useRealTimers();
    }

    expect(await userRow(world.target.id)).toEqual({
      banned: true,
      banReason: "chargeback abuse",
      banExpires: new Date("2026-12-11T10:00:00.000Z"),
      role: "user",
    });
    expect(await sessionCount(world.target.id)).toBe(0);
    expect(await sessionCount(world.bystander.id)).toBe(bystanderSessions);
    expect(domainEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.banned",
        scope: "user",
        organizationId: null,
        actorUserId: world.admin.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          userId: world.target.id,
          reason: "chargeback abuse",
          expiresAt: "2026-12-11T10:00:00.000Z",
        },
      },
    ]);
  });

  it("an indefinite ban stores a null expiry and emits a null expiresAt", async () => {
    const result = await as(world.adminHeaders, () =>
      banUserCommand({
        userId: world.target.id,
        reason: "fraud",
        duration: "indefinite",
      }),
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id, banExpires: null },
    });
    expect(await userRow(world.target.id)).toMatchObject({
      banned: true,
      banReason: "fraud",
      banExpires: null,
    });
    expect(domainEvents).toEqual([
      expect.objectContaining({
        payload: { userId: world.target.id, reason: "fraud", expiresAt: null },
      }),
    ]);
  });

  it("a superadmin without membership in the active organization needs the confirmation and then emits a user-scoped event without the service mode", async () => {
    const refused = await as(world.superadminHeaders, () =>
      banUserCommand({ userId: world.target.id, reason: "fraud" }),
    );

    expect(refused).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Potwierdź zmianę w trybie serwisowym",
    });
    expect((await userRow(world.target.id)).banned).toBe(false);
    expect(domainEvents).toEqual([]);

    const wrongOrganization = await as(world.superadminHeaders, () =>
      banUserCommand(
        { userId: world.target.id, reason: "fraud" },
        confirmationFor(world.orgB.id),
      ),
    );
    expect(wrongOrganization).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Potwierdź zmianę w trybie serwisowym",
    });
    expect((await userRow(world.target.id)).banned).toBe(false);

    const confirmed = await as(world.superadminHeaders, () =>
      banUserCommand(
        { userId: world.target.id, reason: "fraud" },
        confirmationFor(world.orgA.id),
      ),
    );

    expect(confirmed.success).toBe(true);
    expect(domainEvents).toEqual([
      expect.objectContaining({
        name: "users.banned",
        organizationId: null,
        actorUserId: world.superadmin.id,
        serviceMode: false,
      }),
    ]);
  });

  it("suspension is global: the member of organization B banned from organization A loses every session and keeps the membership", async () => {
    await createSession({
      userId: world.target.id,
      activeOrganizationId: world.orgB.id,
    });
    const ownerBSessions = await sessionCount(world.ownerB.id);

    await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.target.id, reason: "fraud" }),
    );

    expect(await sessionCount(world.target.id)).toBe(0);
    expect(
      await prisma.member.count({
        where: { userId: world.target.id, organizationId: world.orgB.id },
      }),
    ).toBe(1);
    expect((await userRow(world.ownerB.id)).banned).toBe(false);
    expect((await userRow(world.bystander.id)).banned).toBe(false);
    expect(await sessionCount(world.ownerB.id)).toBe(ownerBSessions);
    expect(domainEvents).toHaveLength(1);
    expect(domainEvents[0]).toMatchObject({ organizationId: null });
  });

  it("an organization owner without a global admin role is denied and nothing changes", async () => {
    await createSession({
      userId: world.target.id,
      activeOrganizationId: world.orgB.id,
    });

    const result = await as(world.ownerBHeaders, () =>
      banUserCommand({ userId: world.target.id, reason: "fraud" }),
    );

    expect(result).toEqual(FAILURES.denied.pl);
    expect((await userRow(world.target.id)).banned).toBe(false);
    expect(await sessionCount(world.target.id)).toBe(1);
    expect(domainEvents).toEqual([]);
  });

  it("an admin cannot ban a superadmin: row and sessions are untouched", async () => {
    const result = await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.superadmin.id, reason: "fraud" }),
    );

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expect((await userRow(world.superadmin.id)).banned).toBe(false);
    expect(await sessionCount(world.superadmin.id)).toBe(1);
    expect(domainEvents).toEqual([]);
  });

  it("an impersonation session is refused and nothing changes", async () => {
    const impersonated = await createSession({
      userId: world.otherAdmin.id,
      activeOrganizationId: world.orgA.id,
    });
    await prisma.session.update({
      where: { id: impersonated.id },
      data: { impersonatedBy: world.superadmin.id },
    });
    const { token } = await prisma.session.findUniqueOrThrow({
      where: { id: impersonated.id },
      select: { token: true },
    });
    const cookie = await serializeSignedCookie(
      "better-auth.session_token",
      token,
      process.env.BETTER_AUTH_SECRET ?? "",
    );

    const result = await as(
      new Headers({ cookie: cookie.split(";")[0] ?? "" }),
      () => banUserCommand({ userId: world.target.id, reason: "fraud" }),
    );

    expect(result).toEqual(FAILURES.impersonating.pl);
    expect((await userRow(world.target.id)).banned).toBe(false);
  });

  it("an expired timed ban is replaced by the new ban", async () => {
    await suspend(world.target.id, {
      banReason: "old",
      banExpires: new Date("2020-01-01T00:00:00.000Z"),
    });

    const result = await as(world.adminHeaders, () =>
      banUserCommand({
        userId: world.target.id,
        reason: "new reason",
        duration: "indefinite",
      }),
    );

    expect(result.success).toBe(true);
    expect(await userRow(world.target.id)).toMatchObject({
      banned: true,
      banReason: "new reason",
      banExpires: null,
    });
  });

  it("an active ban is not overwritten: the second call is refused and the first reason stays", async () => {
    await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.target.id, reason: "first" }),
    );

    const second = await as(world.superadminHeaders, () =>
      banUserCommand(
        { userId: world.target.id, reason: "second" },
        confirmationFor(world.orgA.id),
      ),
    );

    expect(second).toEqual(FAILURES.alreadySuspended.pl);
    expect((await userRow(world.target.id)).banReason).toBe("first");
    expect(domainEvents).toHaveLength(1);
  });

  it("logs one info line with ids only and no reason", async () => {
    const info = vi.spyOn(logger, "info");

    await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.target.id, reason: "secret reason" }),
    );

    expect(accountActionLogs(info)).toEqual([
      [
        "[USERS] account action",
        {
          action: "users.ban",
          actorUserId: world.admin.id,
          userId: world.target.id,
        },
      ],
    ]);
    expect(JSON.stringify(info.mock.calls)).not.toContain("secret reason");
    expect(JSON.stringify(info.mock.calls)).not.toContain("target@b.example");
  });
});

describe("users.ban atomicity", () => {
  it("a failing session purge rolls the ban back: the row, the sessions, the events and the log are unchanged", async () => {
    await createSession({
      userId: world.target.id,
      activeOrganizationId: world.orgB.id,
    });
    await createSession({
      userId: world.target.id,
      activeOrganizationId: world.orgA.id,
    });
    const info = vi.spyOn(logger, "info");
    await prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION fail_session_delete() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'forced session purge failure'; END; $$ LANGUAGE plpgsql`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_session_delete BEFORE DELETE ON "sessions" FOR EACH ROW EXECUTE FUNCTION fail_session_delete()`,
    );

    try {
      const result = await as(world.adminHeaders, () =>
        banUserCommand({ userId: world.target.id, reason: "fraud" }),
      );

      expect(result).toEqual(FAILURES.banFailed.pl);
    } finally {
      await prisma.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS fail_session_delete ON "sessions"`,
      );
      await prisma.$executeRawUnsafe(
        `DROP FUNCTION IF EXISTS fail_session_delete()`,
      );
    }

    expect(await userRow(world.target.id)).toEqual({
      banned: false,
      banReason: null,
      banExpires: null,
      role: "user",
    });
    expect(await sessionCount(world.target.id)).toBe(2);
    expect(domainEvents).toEqual([]);
    expect(accountActionLogs(info)).toEqual([]);
  });
});

describe("users.ban concurrency", () => {
  it("two admins banning the same user at once: exactly one wins, one event, the winner's reason and actor", async () => {
    for (let round = 0; round < 8; round += 1) {
      domainEvents.length = 0;
      await restore(world.target.id);
      await createSession({
        userId: world.target.id,
        activeOrganizationId: world.orgA.id,
      });
      const info = vi.spyOn(logger, "info");

      const [fromAdmin, fromSuperadmin] = await Promise.all([
        as(world.adminHeaders, () =>
          banUserCommand({
            userId: world.target.id,
            reason: "reason of admin",
          }),
        ),
        as(world.superadminHeaders, () =>
          banUserCommand(
            { userId: world.target.id, reason: "reason of superadmin" },
            confirmationFor(world.orgA.id),
          ),
        ),
      ]);

      const results = [fromAdmin, fromSuperadmin];
      expect(results.filter((result) => result.success)).toHaveLength(1);
      expect(
        results.filter(
          (result) =>
            !result.success && result.error === MESSAGES.alreadySuspended.pl,
        ),
      ).toHaveLength(1);
      const adminWon = fromAdmin.success;
      const winner = adminWon
        ? { id: world.admin.id, reason: "reason of admin" }
        : { id: world.superadmin.id, reason: "reason of superadmin" };
      expect(domainEvents).toEqual([
        expect.objectContaining({
          name: "users.banned",
          actorUserId: winner.id,
          payload: expect.objectContaining({ reason: winner.reason }),
        }),
      ]);
      expect((await userRow(world.target.id)).banReason).toBe(winner.reason);
      expect(accountActionLogs(info)).toEqual([
        [
          "[USERS] account action",
          {
            action: "users.ban",
            actorUserId: winner.id,
            userId: world.target.id,
          },
        ],
      ]);
      expect(await sessionCount(world.target.id)).toBe(0);
      info.mockRestore();
    }
  });

  it("a ban racing an unban resolves to whichever commits first; a lost ban purges nothing and emits nothing", async () => {
    for (let round = 0; round < 8; round += 1) {
      domainEvents.length = 0;
      await prisma.session.deleteMany({ where: { userId: world.target.id } });
      await suspend(world.target.id);

      let sessionAfterUnban = "";
      const [unbanResult, banResult] = await Promise.all([
        as(world.adminHeaders, async () => {
          const outcome = await unbanUserCommand({ userId: world.target.id });
          const created = await createSession({
            userId: world.target.id,
            activeOrganizationId: world.orgA.id,
          });
          sessionAfterUnban = created.id;
          return outcome;
        }),
        as(world.superadminHeaders, () =>
          banUserCommand(
            { userId: world.target.id, reason: "racing ban" },
            confirmationFor(world.orgA.id),
          ),
        ),
      ]);

      expect(unbanResult).toEqual({
        success: true,
        data: { userId: world.target.id },
      });
      const bannedEvents = domainEvents.filter(
        (event) => (event as DomainEvent).name === "users.banned",
      );
      expect(bannedEvents).toHaveLength(banResult.success ? 1 : 0);
      expect(
        domainEvents.filter(
          (event) => (event as DomainEvent).name === "users.unbanned",
        ),
      ).toHaveLength(1);
      expect((await userRow(world.target.id)).banned).toBe(banResult.success);
      if (!banResult.success) {
        expect(banResult).toEqual(FAILURES.alreadySuspended.pl);
        expect(
          await prisma.session.count({ where: { id: sessionAfterUnban } }),
        ).toBe(1);
      }
    }
  });
});

describe("applyBan and applyUnban predicates on real rows", () => {
  const NOW = new Date("2026-12-04T10:00:00.000Z");

  function ban(
    userId: string,
    options: {
      banExpires?: Date | null;
      actorIsSuperadmin?: boolean;
      targetIsGlobalAdmin?: boolean;
    } = {},
  ) {
    return applyBan({
      userId,
      reason: "predicate check",
      banExpires: options.banExpires ?? null,
      now: NOW,
      actorIsSuperadmin: options.actorIsSuperadmin ?? false,
      targetIsGlobalAdmin: options.targetIsGlobalAdmin ?? false,
    });
  }

  it("a row whose ban expires exactly now is still suspended: applyBan refuses it and applyUnban restores it", async () => {
    await suspend(world.target.id, { banExpires: new Date(NOW) });

    expect(await ban(world.target.id)).toBe("lost-write");
    expect((await userRow(world.target.id)).banReason).toBe("earlier reason");
    expect(await applyUnban({ userId: world.target.id, now: NOW })).toBe(true);
    expect((await userRow(world.target.id)).banned).toBe(false);
  });

  it("a row whose ban expired a millisecond ago is no longer suspended: applyBan applies and applyUnban refuses", async () => {
    await suspend(world.target.id, {
      banExpires: new Date("2026-12-04T09:59:59.999Z"),
    });

    expect(await applyUnban({ userId: world.target.id, now: NOW })).toBe(false);
    expect((await userRow(world.target.id)).banned).toBe(true);
    expect(await ban(world.target.id)).toBe("applied");
    expect((await userRow(world.target.id)).banReason).toBe("predicate check");
  });

  it("an indefinitely suspended row is refused by applyBan and restored by applyUnban", async () => {
    await suspend(world.target.id);

    expect(await ban(world.target.id)).toBe("lost-write");
    expect(await applyUnban({ userId: world.target.id, now: NOW })).toBe(true);
    expect(await userRow(world.target.id)).toMatchObject({
      banned: false,
      banReason: null,
      banExpires: null,
    });
  });

  it("a row with a null banned flag is banned and cannot be unbanned", async () => {
    await prisma.user.update({
      where: { id: world.target.id },
      data: { banned: null },
    });

    expect(await applyUnban({ userId: world.target.id, now: NOW })).toBe(false);
    expect(await ban(world.target.id)).toBe("applied");
  });

  it("an active row that is not suspended is banned once and the second call finds nothing", async () => {
    await createSession({
      userId: world.target.id,
      activeOrganizationId: null,
    });

    expect(await ban(world.target.id)).toBe("applied");
    expect(await sessionCount(world.target.id)).toBe(0);
    expect(await ban(world.target.id)).toBe("lost-write");
  });

  it("a lost compare and set purges no session", async () => {
    await suspend(world.target.id);
    await createSession({
      userId: world.target.id,
      activeOrganizationId: null,
    });

    expect(await ban(world.target.id)).toBe("lost-write");
    expect(await sessionCount(world.target.id)).toBe(1);
  });

  it("an unknown user id matches nothing", async () => {
    expect(await ban(testId("no-such-user"))).toBe("lost-write");
    expect(await applyUnban({ userId: testId("no-such-user"), now: NOW })).toBe(
      false,
    );
  });

  it.each(["superadmin", "user,superadmin", "admin,superadmin"])(
    "a non-superadmin actor cannot ban an account with the stored role %s",
    async (role) => {
      await prisma.user.update({
        where: { id: world.target.id },
        data: { role },
      });
      await createSession({
        userId: world.target.id,
        activeOrganizationId: null,
      });

      expect(await ban(world.target.id, { actorIsSuperadmin: false })).toBe(
        "lost-write",
      );
      expect((await userRow(world.target.id)).banned).toBe(false);
      expect(await sessionCount(world.target.id)).toBe(1);
    },
  );

  it("a superadmin actor can ban a superadmin account", async () => {
    await prisma.user.update({
      where: { id: world.target.id },
      data: { role: "superadmin" },
    });

    expect(await ban(world.target.id, { actorIsSuperadmin: true })).toBe(
      "applied",
    );
    expect((await userRow(world.target.id)).banned).toBe(true);
  });

  it("a non-superadmin actor can ban an admin account", async () => {
    await prisma.user.update({
      where: { id: world.target.id },
      data: { role: "admin" },
    });

    expect(await ban(world.target.id, { actorIsSuperadmin: false })).toBe(
      "applied",
    );
  });
});

describe("users.ban last active admin guard on real Postgres", () => {
  const NOW = new Date("2026-12-04T10:00:00.000Z");
  const ROUND_LOCALES = [
    "pl",
    "en",
    "pl",
    "en",
    "pl",
    "en",
    "pl",
    "en",
  ] as const;

  async function demoteToUser(...ids: string[]) {
    await prisma.user.updateMany({
      where: { id: { in: ids } },
      data: { role: "user" },
    });
  }

  function ban(userId: string, targetIsGlobalAdmin: boolean) {
    return applyBan({
      userId,
      reason: "guard check",
      banExpires: null,
      now: NOW,
      actorIsSuperadmin: false,
      targetIsGlobalAdmin,
    });
  }

  it("two admins who are the only active admins banning each other at once: exactly one wins, the other is refused, one event, an active admin remains", async () => {
    await demoteToUser(world.superadmin.id);
    for (let round = 0; round < 8; round += 1) {
      const locale = ROUND_LOCALES[round] ?? "pl";
      translationState.locale = locale;
      domainEvents.length = 0;
      await restore(world.admin.id);
      await restore(world.otherAdmin.id);
      await prisma.session.deleteMany({
        where: { userId: { in: [world.admin.id, world.otherAdmin.id] } },
      });
      const headersOfA = await headersFor(world.admin.id, world.orgA.id);
      const headersOfB = await headersFor(world.otherAdmin.id, world.orgA.id);
      const info = vi.spyOn(logger, "info");

      const [aBansB, bBansA] = await Promise.all([
        as(headersOfA, () =>
          banUserCommand({ userId: world.otherAdmin.id, reason: "a bans b" }),
        ),
        as(headersOfB, () =>
          banUserCommand({ userId: world.admin.id, reason: "b bans a" }),
        ),
      ]);

      const results = [aBansB, bBansA];
      expect(accountActionLogs(info)).toHaveLength(1);
      info.mockRestore();
      expect(results.filter((result) => result.success)).toHaveLength(1);
      const failures = results.filter((result) => !result.success);
      expect(failures).toHaveLength(1);
      expect([
        "users.last-admin",
        "core.denied",
        "core.session-expired",
        "users.ban-failed",
      ]).toContain((failures[0] as { code: string }).code);
      if ((failures[0] as { code: string }).code === "users.last-admin") {
        expect(failures[0]).toEqual(FAILURES.lastAdmin[locale]);
      }
      expect(domainEvents).toHaveLength(1);
      const bannedFlags = [
        (await userRow(world.admin.id)).banned,
        (await userRow(world.otherAdmin.id)).banned,
      ];
      expect(bannedFlags.filter(Boolean)).toHaveLength(1);
      expect((await userRow(world.otherAdmin.id)).banned).toBe(aBansB.success);
      expect((await userRow(world.admin.id)).banned).toBe(bBansA.success);
      expect(
        await prisma.user.count({
          where: {
            id: { in: [world.admin.id, world.otherAdmin.id] },
            banned: false,
          },
        }),
      ).toBe(1);
    }
  });

  it("three active admins: one admin bans another", async () => {
    await demoteToUser(world.superadmin.id);
    await createUser({ email: "admin3@a.example", role: "admin" });

    const result = await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.otherAdmin.id, reason: "fraud" }),
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.otherAdmin.id, banExpires: null },
    });
    expect((await userRow(world.otherAdmin.id)).banned).toBe(true);
  });

  it("the only admin bans a plain user: the guard applies to admin targets only", async () => {
    await demoteToUser(world.superadmin.id, world.otherAdmin.id);

    const result = await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.target.id, reason: "fraud" }),
    );

    expect(result.success).toBe(true);
    expect((await userRow(world.target.id)).banned).toBe(true);
  });

  it("a superadmin bans the only other admin: the superadmin counts as an active admin", async () => {
    await demoteToUser(world.admin.id);

    const result = await as(world.superadminHeaders, () =>
      banUserCommand(
        { userId: world.otherAdmin.id, reason: "fraud" },
        confirmationFor(world.orgA.id),
      ),
    );

    expect(result.success).toBe(true);
    expect((await userRow(world.otherAdmin.id)).banned).toBe(true);
  });

  it("a lapsed timed ban counts as active when the actor is suspended and nobody else is left", async () => {
    await demoteToUser(world.superadmin.id);
    const lapsed = await createUser({
      email: "lapsed@a.example",
      role: "admin",
    });
    await suspend(lapsed.id, {
      banExpires: new Date("2020-01-01T00:00:00.000Z"),
    });
    await suspend(world.admin.id);

    expect(await ban(world.otherAdmin.id, true)).toBe("applied");
    expect((await userRow(world.otherAdmin.id)).banned).toBe(true);
  });

  it("the actor already suspended and the only other admin suspended without expiry: the write is refused and nothing changes", async () => {
    await demoteToUser(world.superadmin.id);
    const spare = await createUser({ email: "spare@a.example", role: "admin" });
    await suspend(spare.id);
    await suspend(world.admin.id);
    await createSession({
      userId: world.otherAdmin.id,
      activeOrganizationId: world.orgA.id,
    });
    const sessions = await sessionCount(world.otherAdmin.id);

    expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");

    expect((await userRow(world.otherAdmin.id)).banned).toBe(false);
    expect(await sessionCount(world.otherAdmin.id)).toBe(sessions);
  });

  it("a remaining admin suspended until the future does not count as active", async () => {
    await demoteToUser(world.superadmin.id);
    await suspend(world.admin.id, {
      banExpires: new Date("2999-01-01T00:00:00.000Z"),
    });

    expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");
    expect((await userRow(world.otherAdmin.id)).banned).toBe(false);
  });

  it("a remaining admin whose ban expires exactly now is still suspended", async () => {
    await demoteToUser(world.superadmin.id);
    await suspend(world.admin.id, { banExpires: new Date(NOW) });

    expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");
  });

  it("a remaining admin whose ban expired a millisecond ago counts as active", async () => {
    await demoteToUser(world.superadmin.id);
    await suspend(world.admin.id, {
      banExpires: new Date("2026-12-04T09:59:59.999Z"),
    });

    expect(await ban(world.otherAdmin.id, true)).toBe("applied");
  });

  it("a remaining admin with a null banned flag counts as active", async () => {
    await demoteToUser(world.superadmin.id);
    await prisma.user.update({
      where: { id: world.admin.id },
      data: { banned: null },
    });

    expect(await ban(world.otherAdmin.id, true)).toBe("applied");
  });

  it("a remaining superadmin alone is enough for banning an admin", async () => {
    await demoteToUser(world.admin.id);

    expect(await ban(world.otherAdmin.id, true)).toBe("applied");
  });

  it.each(["user,admin", "admin,user", "admin,superadmin"])(
    "a remaining account with the mixed stored role %s is not a global admin and does not count",
    async (role) => {
      await demoteToUser(world.superadmin.id);
      await prisma.user.update({
        where: { id: world.admin.id },
        data: { role },
      });

      expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");
      expect((await userRow(world.otherAdmin.id)).banned).toBe(false);
    },
  );

  it("the target is never counted as its own replacement", async () => {
    await demoteToUser(world.superadmin.id, world.admin.id);

    expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");
    expect((await userRow(world.otherAdmin.id)).banned).toBe(false);
  });

  it("the guard is skipped when the target is not marked as a global admin", async () => {
    await demoteToUser(world.superadmin.id, world.admin.id);

    expect(await ban(world.otherAdmin.id, false)).toBe("applied");
  });

  it("plain users do not count as admins: banning the last admin is refused while only users remain", async () => {
    await demoteToUser(world.superadmin.id, world.admin.id);

    expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");
    expect((await userRow(world.otherAdmin.id)).banned).toBe(false);
  });

  it("a remaining admin suspended with a future expiry is not counted", async () => {
    await demoteToUser(world.superadmin.id);
    await suspend(world.admin.id, {
      banExpires: new Date("2999-01-01T00:00:00.000Z"),
    });

    expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");
  });

  it("a remaining admin suspended without expiry is not counted", async () => {
    await demoteToUser(world.superadmin.id);
    await suspend(world.admin.id);

    expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");
  });

  it("a remaining admin whose ban expired in the past is counted", async () => {
    await demoteToUser(world.superadmin.id);
    await suspend(world.admin.id, {
      banExpires: new Date("2020-01-01T00:00:00.000Z"),
    });

    expect(await ban(world.otherAdmin.id, true)).toBe("applied");
  });

  it("a remaining admin with banned false is counted", async () => {
    await demoteToUser(world.superadmin.id);
    await prisma.user.update({
      where: { id: world.admin.id },
      data: { banned: false, banReason: null, banExpires: null },
    });

    expect(await ban(world.otherAdmin.id, true)).toBe("applied");
  });

  it("a remaining admin with banned null is counted", async () => {
    await demoteToUser(world.superadmin.id);
    await prisma.user.update({
      where: { id: world.admin.id },
      data: { banned: null, banReason: null, banExpires: null },
    });

    expect(await ban(world.otherAdmin.id, true)).toBe("applied");
  });

  it("a remaining superadmin whose ban has no expiry is not counted", async () => {
    await demoteToUser(world.admin.id);
    await suspend(world.superadmin.id);

    expect(await ban(world.otherAdmin.id, true)).toBe("last-admin");
  });

  it("an admin acting on their own account is refused as self before the guard", async () => {
    await demoteToUser(world.superadmin.id, world.otherAdmin.id);

    const result = await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.admin.id, reason: "fraud" }),
    );

    expect(result).toEqual(FAILURES.self.pl);
  });

  it("a user without a global admin role is denied and the admin target stays active", async () => {
    const result = await as(world.ownerBHeaders, () =>
      banUserCommand({ userId: world.otherAdmin.id, reason: "fraud" }),
    );

    expect(result).toEqual(FAILURES.denied.pl);
    expect((await userRow(world.otherAdmin.id)).banned).toBe(false);
  });

  it("a superadmin in service mode without the confirmation is refused before the guard and nothing changes", async () => {
    await demoteToUser(world.admin.id);

    const result = await as(world.superadminHeaders, () =>
      banUserCommand({ userId: world.otherAdmin.id, reason: "fraud" }),
    );

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Potwierdź zmianę w trybie serwisowym",
    });
    expect((await userRow(world.otherAdmin.id)).banned).toBe(false);
  });

  it("invalid input is refused before the guard", async () => {
    const result = await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.otherAdmin.id, reason: "   " }),
    );

    expect(result).toEqual(FAILURES.reasonRequired.pl);
  });
});

describe("users.unban on real Postgres", () => {
  it("restores a suspended user: the three fields are cleared, sessions are untouched, one event", async () => {
    await suspend(world.target.id, {
      banReason: "old",
      banExpires: new Date("2999-01-01T00:00:00.000Z"),
    });
    await createSession({
      userId: world.target.id,
      activeOrganizationId: null,
    });

    const result = await as(world.adminHeaders, () =>
      unbanUserCommand({ userId: world.target.id }),
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id },
    });
    expect(await userRow(world.target.id)).toEqual({
      banned: false,
      banReason: null,
      banExpires: null,
      role: "user",
    });
    expect(await sessionCount(world.target.id)).toBe(1);
    expect(domainEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.unbanned",
        scope: "user",
        organizationId: null,
        actorUserId: world.admin.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: world.target.id },
      },
    ]);
  });

  it("a user who is not suspended is refused without an event", async () => {
    const result = await as(world.adminHeaders, () =>
      unbanUserCommand({ userId: world.target.id }),
    );

    expect(result).toEqual(FAILURES.notSuspended.pl);
    expect(domainEvents).toEqual([]);
  });

  it("an expired ban counts as not suspended and the row is left as it was", async () => {
    await suspend(world.target.id, {
      banReason: "old",
      banExpires: new Date("2020-01-01T00:00:00.000Z"),
    });

    const result = await as(world.adminHeaders, () =>
      unbanUserCommand({ userId: world.target.id }),
    );

    expect(result).toEqual(FAILURES.notSuspended.pl);
    expect(await userRow(world.target.id)).toMatchObject({
      banned: true,
      banReason: "old",
    });
    expect(domainEvents).toEqual([]);
  });

  it("an organization owner without a global admin role is denied and the suspension stays", async () => {
    await suspend(world.target.id);

    const result = await as(world.ownerBHeaders, () =>
      unbanUserCommand({ userId: world.target.id }),
    );

    expect(result).toEqual(FAILURES.denied.pl);
    expect((await userRow(world.target.id)).banned).toBe(true);
    expect(domainEvents).toEqual([]);
  });

  it("an admin cannot restore a suspended superadmin", async () => {
    await suspend(world.superadmin.id);

    const result = await as(world.adminHeaders, () =>
      unbanUserCommand({ userId: world.superadmin.id }),
    );

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expect((await userRow(world.superadmin.id)).banned).toBe(true);
  });

  it("a service mode superadmin needs the confirmation of the active organization", async () => {
    await suspend(world.target.id);

    const refused = await as(world.superadminHeaders, () =>
      unbanUserCommand({ userId: world.target.id }),
    );
    expect(refused).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Potwierdź zmianę w trybie serwisowym",
    });
    expect((await userRow(world.target.id)).banned).toBe(true);

    const confirmed = await as(world.superadminHeaders, () =>
      unbanUserCommand(
        { userId: world.target.id },
        confirmationFor(world.orgA.id),
      ),
    );
    expect(confirmed.success).toBe(true);
    expect(domainEvents).toEqual([
      expect.objectContaining({ name: "users.unbanned", serviceMode: false }),
    ]);
  });

  it("a failing write answers the unban failure and emits nothing", async () => {
    await suspend(world.target.id);
    await prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION fail_user_restore() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'forced restore failure'; END; $$ LANGUAGE plpgsql`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_user_restore BEFORE UPDATE ON "users" FOR EACH ROW WHEN (NEW.banned = false) EXECUTE FUNCTION fail_user_restore()`,
    );

    try {
      const result = await as(world.adminHeaders, () =>
        unbanUserCommand({ userId: world.target.id }),
      );

      expect(result).toEqual(FAILURES.unbanFailed.pl);
    } finally {
      await prisma.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS fail_user_restore ON "users"`,
      );
      await prisma.$executeRawUnsafe(
        `DROP FUNCTION IF EXISTS fail_user_restore()`,
      );
    }

    expect((await userRow(world.target.id)).banned).toBe(true);
    expect(domainEvents).toEqual([]);
  });
});
