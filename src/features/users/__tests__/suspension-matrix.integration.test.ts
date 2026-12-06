import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, domainEvents, mockSendMail } = vi.hoisted(() => ({
  mockSendMail: vi.fn(),
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  domainEvents: [] as { name: string }[],
}));

vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  const record = (event: unknown) => {
    domainEvents.push(event as { name: string });
  };
  return {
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
          "users.password-reset-sent": { id: "probe.reset", run: record },
          "users.sessions-revoked": { id: "probe.revoked", run: record },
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
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("../services/commands/__tests__/users-translations-double"))
      .nextIntlServerDouble,
);
vi.mock("@/features/api-keys/services/api-key-pepper", () => ({
  apiKeyPepper: () => "matrix-test-pepper",
}));
vi.mock("@/features/api-keys/services/api-scopes", () => ({
  knownApiScopes: () => ["organization:read"],
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(async () => ({ data: null })),
  sendPasswordResetEmail: (input: unknown) => mockSendMail(input),
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
}));

import { authenticateApiKey } from "@/features/api-keys/services/authenticate-api-key";
import {
  generateApiKey,
  hashApiKey,
} from "@/features/api-keys/services/api-key-secret";
import { getOrganizationMembersQuery } from "@/features/organizations/services/queries/organization-queries";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { banUserCommand } from "../services/commands/ban-user-command";
import { revokeUserSessionsCommand } from "../services/commands/revoke-user-sessions-command";
import { sendPasswordResetCommand } from "../services/commands/send-password-reset-command";
import { unbanUserCommand } from "../services/commands/unban-user-command";
import { getUserAccountsQuery } from "../services/queries/user-account-queries";
import { MESSAGES } from "../services/commands/__tests__/account-command-fixtures";
import { translationState } from "../services/commands/__tests__/users-translations-double";

type Ids = { id: string };
type ActorKey = "s1" | "a1" | "o1" | "m1" | "o2";

let world: {
  s1: Ids;
  a1: Ids;
  o1: Ids;
  m1: Ids;
  o2: Ids;
  u1: Ids;
  org1: Ids;
  org2: Ids;
  headers: Record<ActorKey, Headers>;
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

function confirmation() {
  return { serviceModeConfirmed: true, organizationId: world.org1.id };
}

function confirmationFor(actor: ActorKey) {
  return actor === "s1" ? confirmation() : undefined;
}

async function userRow(id: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id },
    select: { banned: true, banReason: true, banExpires: true, role: true },
  });
}

function sessionCount(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

function resetRows(userId: string) {
  return prisma.verification.findMany({
    where: { value: userId, identifier: { startsWith: "reset-password:" } },
  });
}

async function suspend(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { banned: true, banReason: "earlier reason", banExpires: null },
  });
}

async function restore(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { banned: false, banReason: null, banExpires: null },
  });
}

type CommandCase = {
  name: string;
  prepare: (userId: string) => Promise<void>;
  run: (userId: string, actor: ActorKey) => Promise<unknown>;
  assertApplied: (userId: string) => Promise<void>;
};

const NOTHING = async () => undefined;

const COMMANDS: CommandCase[] = [
  {
    name: "users.ban",
    prepare: NOTHING,
    run: (userId, actor) =>
      as(world.headers[actor], () =>
        banUserCommand(
          { userId, reason: "matrix reason", duration: "indefinite" },
          confirmationFor(actor),
        ),
      ),
    assertApplied: async (userId) => {
      expect(await userRow(userId)).toMatchObject({
        banned: true,
        banReason: "matrix reason",
      });
      expect(await sessionCount(userId)).toBe(0);
      expect(domainEvents.map((event) => event.name)).toEqual(["users.banned"]);
    },
  },
  {
    name: "users.unban",
    prepare: suspend,
    run: (userId, actor) =>
      as(world.headers[actor], () =>
        unbanUserCommand({ userId }, confirmationFor(actor)),
      ),
    assertApplied: async (userId) => {
      expect(await userRow(userId)).toMatchObject({
        banned: false,
        banReason: null,
        banExpires: null,
      });
      expect(domainEvents.map((event) => event.name)).toEqual([
        "users.unbanned",
      ]);
    },
  },
  {
    name: "users.revoke-sessions",
    prepare: NOTHING,
    run: (userId, actor) =>
      as(world.headers[actor], () =>
        revokeUserSessionsCommand({ userId }, confirmationFor(actor)),
      ),
    assertApplied: async (userId) => {
      expect(await sessionCount(userId)).toBe(0);
      expect(domainEvents.map((event) => event.name)).toEqual([
        "users.sessions-revoked",
      ]);
    },
  },
  {
    name: "users.send-password-reset",
    prepare: NOTHING,
    run: (userId, actor) =>
      as(world.headers[actor], () =>
        sendPasswordResetCommand({ userId }, confirmationFor(actor)),
      ),
    assertApplied: async (userId) => {
      expect(await resetRows(userId)).toHaveLength(1);
      expect(mockSendMail).toHaveBeenCalledTimes(1);
      expect(domainEvents.map((event) => event.name)).toEqual([
        "users.password-reset-sent",
      ]);
    },
  },
];

async function expectUntouched(
  userId: string,
  before: { banned: boolean | null; banReason: string | null; role: string },
  sessionsBefore: number,
) {
  const row = await userRow(userId);
  expect(row.banned).toBe(before.banned);
  expect(row.banReason).toBe(before.banReason);
  expect(row.role).toBe(before.role);
  expect(await sessionCount(userId)).toBe(sessionsBefore);
  expect(domainEvents).toEqual([]);
  expect(mockSendMail).not.toHaveBeenCalled();
  expect(await resetRows(userId)).toHaveLength(0);
}

beforeEach(async () => {
  vi.restoreAllMocks();
  domainEvents.length = 0;
  mockSendMail.mockReset();
  mockSendMail.mockResolvedValue({ data: null });
  translationState.locale = "pl";
  translationState.reject = false;
  await resetDatabase();
  const s1 = await createUser({
    email: "s1@webamigos.example",
    role: "superadmin",
  });
  const a1 = await createUser({ email: "a1@org1.example", role: "admin" });
  const o1 = await createUser({ email: "o1@org1.example" });
  const m1 = await createUser({ email: "m1@org1.example" });
  const o2 = await createUser({ email: "o2@org2.example" });
  const u1 = await createUser({ email: "u1@both.example" });
  const org1 = await createOrganization({
    name: "Org 1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: a1.id, role: "member" },
      { userId: o1.id, role: "owner" },
      { userId: m1.id, role: "member" },
      { userId: u1.id, role: "member" },
    ],
  });
  const org2 = await createOrganization({
    name: "Org 2",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: o2.id, role: "owner" },
      { userId: u1.id, role: "member" },
    ],
  });
  await createSession({ userId: u1.id, activeOrganizationId: org1.id });
  await createSession({ userId: u1.id, activeOrganizationId: org2.id });
  world = {
    s1,
    a1,
    o1,
    m1,
    o2,
    u1,
    org1,
    org2,
    headers: {
      s1: await headersFor(s1.id, org1.id),
      a1: await headersFor(a1.id, org1.id),
      o1: await headersFor(o1.id, org1.id),
      m1: await headersFor(m1.id, org1.id),
      o2: await headersFor(o2.id, org2.id),
    },
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(COMMANDS)("$name account action matrix", (command) => {
  it.each(["m1", "o1", "o2"] as const)(
    "%s without a global admin role is denied and u1 is untouched",
    async (actor) => {
      await command.prepare(world.u1.id);
      const before = await userRow(world.u1.id);
      const sessionsBefore = await sessionCount(world.u1.id);

      const result = await command.run(world.u1.id, actor);

      expect(result).toEqual({ success: false, error: MESSAGES.denied.pl });
      await expectUntouched(world.u1.id, before, sessionsBefore);
    },
  );

  it("a1 succeeds on u1", async () => {
    await command.prepare(world.u1.id);

    const result = await command.run(world.u1.id, "a1");

    expect(result).toMatchObject({ success: true });
    await command.assertApplied(world.u1.id);
  });

  it("s1 succeeds on a1", async () => {
    await command.prepare(world.a1.id);

    const result = await command.run(world.a1.id, "s1");

    expect(result).toMatchObject({ success: true });
    await command.assertApplied(world.a1.id);
  });

  it("a1 on s1 gets the superadmin refusal and s1 is unchanged", async () => {
    await command.prepare(world.s1.id);
    const before = await userRow(world.s1.id);
    const sessionsBefore = await sessionCount(world.s1.id);

    const result = await command.run(world.s1.id, "a1");

    expect(result).toEqual({
      success: false,
      error: MESSAGES.superadminTarget.pl,
    });
    await expectUntouched(world.s1.id, before, sessionsBefore);
  });

  it.each(["a1", "s1"] as const)(
    "%s on itself gets the self refusal",
    async (actor) => {
      const id = world[actor].id;
      await command.prepare(id);
      const before = await userRow(id);
      const sessionsBefore = await sessionCount(id);

      const result = await command.run(id, actor);

      expect(result).toEqual({ success: false, error: MESSAGES.self.pl });
      await expectUntouched(id, before, sessionsBefore);
    },
  );
});

describe("api key of a suspended creator", () => {
  it("still authenticates after the creator is banned", async () => {
    const { plaintext, displayPrefix } = generateApiKey();
    await prisma.apiKey.create({
      data: {
        organizationId: world.org1.id,
        createdById: world.u1.id,
        name: "u1 key",
        displayPrefix,
        hashedKey: hashApiKey(plaintext, "matrix-test-pepper"),
        scopes: ["organization:read"],
      },
    });
    const request = new Request("http://localhost:3000/api/v1/organization", {
      headers: { authorization: `Bearer ${plaintext}` },
    });

    const banned = await as(world.headers.a1, () =>
      banUserCommand({ userId: world.u1.id, reason: "abuse" }),
    );
    const result = await authenticateApiKey(request, "organization:read");

    expect(banned).toMatchObject({ success: true });
    expect((await userRow(world.u1.id)).banned).toBe(true);
    expect(result).toMatchObject({
      ok: true,
      context: { organizationId: world.org1.id },
    });
  });
});

describe("query isolation and reason exposure", () => {
  beforeEach(async () => {
    await prisma.user.update({
      where: { id: world.u1.id },
      data: { banned: true, banReason: "secret-reason-xyz", banExpires: null },
    });
  });

  it("the members of org-1 seen by o1 omit the org-2 owner and hide the reason", async () => {
    const data = await as(world.headers.o1, () =>
      getOrganizationMembersQuery(),
    );

    expect(data.members.map((member) => member.userId).sort()).toEqual(
      [world.a1.id, world.o1.id, world.m1.id, world.u1.id].sort(),
    );
    expect(
      data.members.find((member) => member.userId === world.u1.id)?.suspended,
    ).toBe(true);
    expect(JSON.stringify(data)).not.toContain("secret-reason-xyz");
  });

  it("the members of org-2 seen by o2 omit the org-1 users", async () => {
    const data = await as(world.headers.o2, () =>
      getOrganizationMembersQuery(),
    );

    expect(data.members.map((member) => member.userId).sort()).toEqual(
      [world.o2.id, world.u1.id].sort(),
    );
    expect(JSON.stringify(data)).not.toContain("secret-reason-xyz");
  });

  it.each(["m1", "o1", "o2"] as const)(
    "the account list for %s is not found and leaks no reason",
    async (actor) => {
      await expect(
        as(world.headers[actor], () => getUserAccountsQuery()),
      ).rejects.toThrow("NEXT_NOT_FOUND");
    },
  );

  it("the account list for a1 shows the reason, as the positive control", async () => {
    const list = await as(world.headers.a1, () => getUserAccountsQuery());

    expect(list.find((item) => item.id === world.u1.id)).toMatchObject({
      suspended: true,
      banReason: "secret-reason-xyz",
    });
  });
});

describe("expired ban", () => {
  const PAST = new Date("2020-01-01T00:00:00.000Z");

  beforeEach(async () => {
    await prisma.user.update({
      where: { id: world.u1.id },
      data: { banned: true, banReason: "old reason", banExpires: PAST },
    });
  });

  it("the users query shows suspended false and no reason", async () => {
    const list = await as(world.headers.a1, () => getUserAccountsQuery());

    expect(list.find((item) => item.id === world.u1.id)).toMatchObject({
      suspended: false,
      banReason: null,
      banExpires: null,
    });
  });

  it("users.ban succeeds on it", async () => {
    const result = await as(world.headers.a1, () =>
      banUserCommand({ userId: world.u1.id, reason: "new reason" }),
    );

    expect(result).toMatchObject({ success: true });
    expect(await userRow(world.u1.id)).toMatchObject({
      banned: true,
      banReason: "new reason",
      banExpires: null,
    });
  });

  it("users.unban answers not suspended", async () => {
    const result = await as(world.headers.a1, () =>
      unbanUserCommand({ userId: world.u1.id }),
    );

    expect(result).toEqual({
      success: false,
      error: MESSAGES.notSuspended.pl,
    });
    expect(domainEvents).toEqual([]);
  });
});

describe("stale role after demotion", () => {
  beforeEach(async () => {
    await prisma.user.update({
      where: { id: world.a1.id },
      data: { role: "user" },
    });
  });

  it("a demoted admin's password reset is denied: no token, no mail", async () => {
    const result = await as(world.headers.a1, () =>
      sendPasswordResetCommand({ userId: world.u1.id }),
    );

    expect(result).toEqual({ success: false, error: MESSAGES.denied.pl });
    expect(mockSendMail).not.toHaveBeenCalled();
    expect(await resetRows(world.u1.id)).toHaveLength(0);
    expect(domainEvents).toEqual([]);
  });

  it.each([
    ["users.ban", () => banUserCommand({ userId: world.u1.id, reason: "x" })],
    [
      "users.revoke-sessions",
      () => revokeUserSessionsCommand({ userId: world.u1.id }),
    ],
  ])("a demoted admin's %s is denied", async (_name, call) => {
    const result = await as(world.headers.a1, call);

    expect(result).toEqual({ success: false, error: MESSAGES.denied.pl });
    expect((await userRow(world.u1.id)).banned).toBe(false);
    expect(await sessionCount(world.u1.id)).toBe(2);
  });

  it("a demoted admin's account list is not found", async () => {
    await suspend(world.u1.id);

    await expect(
      as(world.headers.a1, () => getUserAccountsQuery()),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("concurrent account actions, 20 repetitions", () => {
  it("two concurrent bans: exactly one wins and events equal successes", async () => {
    for (let round = 0; round < 20; round += 1) {
      domainEvents.length = 0;
      await restore(world.u1.id);
      await createSession({
        userId: world.u1.id,
        activeOrganizationId: world.org1.id,
      });

      const [fromAdmin, fromSuperadmin] = await Promise.all([
        as(world.headers.a1, () =>
          banUserCommand({ userId: world.u1.id, reason: "reason of a1" }),
        ),
        as(world.headers.s1, () =>
          banUserCommand(
            { userId: world.u1.id, reason: "reason of s1" },
            confirmation(),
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
      const winner = fromAdmin.success
        ? { id: world.a1.id, reason: "reason of a1" }
        : { id: world.s1.id, reason: "reason of s1" };
      expect(domainEvents).toEqual([
        expect.objectContaining({
          name: "users.banned",
          actorUserId: winner.id,
          payload: expect.objectContaining({ reason: winner.reason }),
        }),
      ]);
      expect((await userRow(world.u1.id)).banReason).toBe(winner.reason);
      expect(await sessionCount(world.u1.id)).toBe(0);
    }
  });

  it("a ban racing an unban: banned events equal ban successes and a session after the unban survives a lost ban", async () => {
    for (let round = 0; round < 20; round += 1) {
      domainEvents.length = 0;
      await prisma.session.deleteMany({ where: { userId: world.u1.id } });
      await suspend(world.u1.id);

      let sessionAfterUnban = "";
      const [unbanResult, banResult] = await Promise.all([
        as(world.headers.a1, async () => {
          const outcome = await unbanUserCommand({ userId: world.u1.id });
          const created = await createSession({
            userId: world.u1.id,
            activeOrganizationId: world.org1.id,
          });
          sessionAfterUnban = created.id;
          return outcome;
        }),
        as(world.headers.s1, () =>
          banUserCommand(
            { userId: world.u1.id, reason: "racing ban" },
            confirmation(),
          ),
        ),
      ]);

      expect(unbanResult).toEqual({
        success: true,
        data: { userId: world.u1.id },
      });
      expect(
        domainEvents.filter((event) => event.name === "users.banned"),
      ).toHaveLength(banResult.success ? 1 : 0);
      expect(
        domainEvents.filter((event) => event.name === "users.unbanned"),
      ).toHaveLength(1);
      expect((await userRow(world.u1.id)).banned).toBe(banResult.success);
      if (!banResult.success) {
        expect(banResult).toEqual({
          success: false,
          error: MESSAGES.alreadySuspended.pl,
        });
        expect(
          await prisma.session.count({ where: { id: sessionAfterUnban } }),
        ).toBe(1);
      }
    }
  });
});
