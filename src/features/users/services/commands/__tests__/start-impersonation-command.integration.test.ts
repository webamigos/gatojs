import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, cookieStore } = vi.hoisted(() => ({
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  cookieStore: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    gatoConfig: {},
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [],
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [],
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
  cookies: vi.fn(async () => cookieStore),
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
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(async () => ({ data: null })),
  sendPasswordResetEmail: vi.fn(async () => undefined),
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
}));

import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { startImpersonationCommand } from "../start-impersonation-command";
import { translationState } from "./users-translations-double";
import { testId } from "@/test/ids";

type Ids = { id: string };

let world: {
  superadmin: Ids;
  admin: Ids;
  member: Ids;
  target: Ids;
  secondTarget: Ids;
  adminTarget: Ids;
  orphan: Ids;
  otherSuperadmin: Ids;
  orgA: Ids;
  orgB: Ids;
  superadminHeaders: Headers;
  adminHeaders: Headers;
  memberHeaders: Headers;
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
  return { serviceModeConfirmed: true, organizationId: world.orgB.id };
}

async function impersonationRows(userId: string) {
  return prisma.session.findMany({
    where: { userId, impersonatedBy: { not: null } },
    select: {
      impersonatedBy: true,
      impersonationReason: true,
      activeOrganizationId: true,
    },
  });
}

async function startAsSuperadmin(userId: string, reason: string) {
  return as(world.superadminHeaders, () =>
    startImpersonationCommand({ userId, reason }, confirmation()),
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  translationState.locale = "pl";
  translationState.reject = false;
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const otherSuperadmin = await createUser({
    email: "serwis2@webamigos.example",
    role: "superadmin",
  });
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const member = await createUser({ email: "member@a.example" });
  const target = await createUser({ email: "target@a.example" });
  const secondTarget = await createUser({ email: "second@a.example" });
  const adminTarget = await createUser({
    email: "admin2@a.example",
    role: "admin",
  });
  const orphan = await createUser({ email: "orphan@nowhere.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: member.id, role: "member" },
      { userId: target.id, role: "member" },
      { userId: secondTarget.id, role: "member" },
      { userId: adminTarget.id, role: "admin" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: target.id, role: "member" }],
  });
  world = {
    superadmin,
    admin,
    member,
    target,
    secondTarget,
    adminTarget,
    orphan,
    otherSuperadmin,
    orgA,
    orgB,
    superadminHeaders: await headersFor(superadmin.id, orgB.id),
    adminHeaders: await headersFor(admin.id, orgA.id),
    memberHeaders: await headersFor(member.id, orgA.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("users.start-impersonation on the real auth", () => {
  it("a superadmin starts on a user: result, session row with actor and reason, cookies forwarded", async () => {
    const result = await startAsSuperadmin(world.target.id, "TICKET-42");

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id },
    });
    expect(await impersonationRows(world.target.id)).toEqual([
      {
        impersonatedBy: world.superadmin.id,
        impersonationReason: "TICKET-42",
        activeOrganizationId: world.orgA.id,
      },
    ]);
    const forwardedNames = cookieStore.set.mock.calls.map((call) => call[0]);
    expect(forwardedNames).toContain("better-auth.session_token");
  });

  it("the reason is stored trimmed", async () => {
    await startAsSuperadmin(world.target.id, "  TICKET-42  ");

    const rows = await impersonationRows(world.target.id);
    expect(rows.map((row) => row.impersonationReason)).toEqual(["TICKET-42"]);
  });

  it("the new session's active organization is the target's oldest membership, not the actor's active organization", async () => {
    await startAsSuperadmin(world.target.id, "TICKET-42");

    const rows = await impersonationRows(world.target.id);
    expect(rows.map((row) => row.activeOrganizationId)).toEqual([
      world.orgA.id,
    ]);
    expect(world.orgA.id).not.toBe(world.orgB.id);
  });

  it("the actor's own session carries no reason and no impersonator", async () => {
    await startAsSuperadmin(world.target.id, "TICKET-42");

    const rows = await prisma.session.findMany({
      where: { userId: world.superadmin.id },
      select: { impersonatedBy: true, impersonationReason: true },
    });
    expect(rows).toEqual([{ impersonatedBy: null, impersonationReason: null }]);
  });

  it("two concurrent starts store their own reasons on their own sessions", async () => {
    const [first, second] = await Promise.all([
      startAsSuperadmin(world.target.id, "A"),
      startAsSuperadmin(world.secondTarget.id, "B"),
    ]);

    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    expect(
      (await impersonationRows(world.target.id)).map(
        (row) => row.impersonationReason,
      ),
    ).toEqual(["A"]);
    expect(
      (await impersonationRows(world.secondTarget.id)).map(
        (row) => row.impersonationReason,
      ),
    ).toEqual(["B"]);
  });

  it("a superadmin may start on an admin", async () => {
    const result = await startAsSuperadmin(world.adminTarget.id, "TICKET-9");

    expect(result.success).toBe(true);
    expect(await impersonationRows(world.adminTarget.id)).toHaveLength(1);
  });
});

describe("users.start-impersonation refusals on the real auth", () => {
  it.each(["", "   "])(
    "the blank reason %j is users.reason-required and creates no session",
    async (reason) => {
      const result = await startAsSuperadmin(world.target.id, reason);

      expect(result).toEqual({
        success: false,
        code: "users.reason-required",
        error: "Podaj powód",
      });
      expect(await impersonationRows(world.target.id)).toEqual([]);
    },
  );

  it("a reason of 500 characters succeeds and 501 is users.reason-too-long", async () => {
    const ok = await startAsSuperadmin(world.target.id, "a".repeat(500));
    const tooLong = await startAsSuperadmin(
      world.secondTarget.id,
      "a".repeat(501),
    );

    expect(ok.success).toBe(true);
    expect(tooLong).toMatchObject({
      success: false,
      code: "users.reason-too-long",
    });
    expect(await impersonationRows(world.secondTarget.id)).toEqual([]);
  });

  it("an admin without ADMIN_IMPERSONATION is core.denied and creates no session", async () => {
    const result = await as(world.adminHeaders, () =>
      startImpersonationCommand({
        userId: world.target.id,
        reason: "TICKET-1",
      }),
    );

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "Brak uprawnień",
    });
    expect(await impersonationRows(world.target.id)).toEqual([]);
  });

  it("an organization member who is not a global admin is core.denied", async () => {
    const result = await as(world.memberHeaders, () =>
      startImpersonationCommand({
        userId: world.target.id,
        reason: "TICKET-1",
      }),
    );

    expect(result).toMatchObject({ success: false, code: "core.denied" });
    expect(await impersonationRows(world.target.id)).toEqual([]);
  });

  it("a superadmin cannot start on another superadmin", async () => {
    const result = await startAsSuperadmin(world.otherSuperadmin.id, "T-1");

    expect(result).toMatchObject({ success: false, code: "core.denied" });
    expect(await impersonationRows(world.otherSuperadmin.id)).toEqual([]);
  });

  it("a target without any membership is users.impersonation-no-organization and creates no session", async () => {
    const result = await startAsSuperadmin(world.orphan.id, "TICKET-1");

    expect(result).toEqual({
      success: false,
      code: "users.impersonation-no-organization",
      error:
        "To konto nie należy do żadnej organizacji, więc nie można się pod nie podszyć",
    });
    expect(
      await prisma.session.count({ where: { userId: world.orphan.id } }),
    ).toBe(0);
  });

  it("a start from inside an impersonation session is refused and creates no second session", async () => {
    const first = await startAsSuperadmin(world.adminTarget.id, "TICKET-1");
    expect(first.success).toBe(true);
    const { token } = await prisma.session.findFirstOrThrow({
      where: { userId: world.adminTarget.id, impersonatedBy: { not: null } },
      select: { token: true },
    });
    const cookie = await serializeSignedCookie(
      "better-auth.session_token",
      token,
      process.env.BETTER_AUTH_SECRET ?? "",
    );
    const impersonatedHeaders = new Headers({
      cookie: cookie.split(";")[0] ?? "",
    });

    const chained = await as(impersonatedHeaders, () =>
      startImpersonationCommand({
        userId: world.target.id,
        reason: "TICKET-2",
      }),
    );

    expect(chained).toMatchObject({
      success: false,
      code: "core.impersonation-blocked",
    });
    expect(await impersonationRows(world.target.id)).toEqual([]);
  });

  it("starting on one's own id is users.self", async () => {
    const result = await startAsSuperadmin(world.superadmin.id, "TICKET-1");

    expect(result).toMatchObject({ success: false, code: "users.self" });
    expect(await impersonationRows(world.superadmin.id)).toEqual([]);
  });

  it("an unknown userId is users.user-not-found", async () => {
    const result = await startAsSuperadmin(testId("no-such-user"), "TICKET-1");

    expect(result).toMatchObject({
      success: false,
      code: "users.user-not-found",
    });
  });

  it("a superadmin in service mode without the confirmation is refused and writes nothing", async () => {
    const result = await as(world.superadminHeaders, () =>
      startImpersonationCommand({
        userId: world.target.id,
        reason: "TICKET-1",
      }),
    );

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Potwierdź zmianę w trybie serwisowym",
    });
    expect(await impersonationRows(world.target.id)).toEqual([]);
  });

  it("a request without a session creates no impersonation session", async () => {
    const outcome = await as(new Headers(), () =>
      startImpersonationCommand({
        userId: world.target.id,
        reason: "TICKET-1",
      }),
    ).then(
      (result) => result,
      () => ({ success: false }),
    );

    expect(outcome.success).toBe(false);
    expect(await impersonationRows(world.target.id)).toEqual([]);
  });

  it("a direct auth call after a refused command still has no open scope", async () => {
    await startAsSuperadmin(world.orphan.id, "TICKET-1");
    const { auth } = await import("@/shared/lib/auth");

    await expect(
      auth.api.impersonateUser({
        headers: world.superadminHeaders,
        body: { userId: world.target.id },
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(await impersonationRows(world.target.id)).toEqual([]);
  });
});

describe("users.start-impersonation when the cookies cannot be forwarded", () => {
  it("returns users.impersonation-start-failed, logs it and revokes the created impersonation session only", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    await headersFor(world.target.id, world.orgA.id);
    const before = await prisma.session.count({
      where: { userId: world.target.id },
    });
    cookieStore.set.mockImplementationOnce(() => {
      throw new Error("cookies unavailable");
    });

    const result = await startAsSuperadmin(world.target.id, "TICKET-1");

    expect(result).toEqual({
      success: false,
      code: "users.impersonation-start-failed",
      error: "Nie udało się zalogować jako ten użytkownik",
    });
    expect(await impersonationRows(world.target.id)).toEqual([]);
    expect(
      await prisma.session.count({ where: { userId: world.target.id } }),
    ).toBe(before);
    expect(error).toHaveBeenCalledWith(
      "[USERS] Impersonation start failed",
      expect.objectContaining({
        actorUserId: world.superadmin.id,
        userId: world.target.id,
      }),
    );
    expect(
      await prisma.session.count({ where: { userId: world.superadmin.id } }),
    ).toBe(1);
    error.mockRestore();
  });
});
