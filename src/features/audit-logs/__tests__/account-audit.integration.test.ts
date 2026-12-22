import { hashPassword } from "better-auth/crypto";
import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditEvent } from "@/shared/lib/audit";

const { headerStore, sinkFailure } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
  sinkFailure: { error: null as Error | null },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "en"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("../audit-sink", () => ({
  // WHY: the registry imports the sink while audit.ts loads, so importing the writer in the
  // mock factory would wait for itself.
  auditSink: async (event: AuditEvent) => {
    if (sinkFailure.error !== null) {
      throw sinkFailure.error;
    }
    const { writeAuditLog } = await import("../services/write-audit-log");
    await writeAuditLog(event);
  },
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { banUserCommand } from "@/features/users/services/commands/ban-user-command";
import { removeUserCommand } from "@/features/users/services/commands/remove-user-command";
import { revokeUserSessionsCommand } from "@/features/users/services/commands/revoke-user-sessions-command";
import { sendPasswordResetCommand } from "@/features/users/services/commands/send-password-reset-command";
import { setUserRoleCommand } from "@/features/users/services/commands/set-user-role-command";
import { unbanUserCommand } from "@/features/users/services/commands/unban-user-command";
import { auth } from "@/shared/lib/auth";
import { createPasswordResetUrl } from "@/shared/lib/auth/password-reset-url";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { adminRemove } from "../../../../scripts/lib/admin-remove";
import { listAuditLogsQuery } from "../services/queries/audit-log-queries";

type Ids = { id: string };

const OLD_PASSWORD = "old-pass-1";
const NEW_PASSWORD = "new-pass-123";
const IMAGE = "https://cdn.example.com/anna.png";

let orgA: Ids;
let orgB: Ids;
let owner: Ids;
let admin: Ids;
let superadmin: Ids;
let target: Ids;

async function headersFor(
  user: Ids,
  organization: Ids | null,
  impersonatedBy: string | null = null,
): Promise<Headers> {
  const { id } = await createSession({
    userId: user.id,
    activeOrganizationId: organization?.id ?? null,
  });
  const { token } = await prisma.session.update({
    where: { id },
    data: { impersonatedBy },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function signIn(user: Ids, organization: Ids): Promise<void> {
  headerStore.current = await headersFor(user, organization);
}

function accountRows() {
  return prisma.accountAuditLog.findMany({
    omit: { id: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
}

function organizationRows() {
  return withoutTenantScope("test assertion", () =>
    prisma.auditLog.findMany({
      select: { organizationId: true, userId: true, action: true },
      orderBy: [{ organization: { createdAt: "asc" } }, { action: "asc" }],
    }),
  );
}

async function suspendTarget(): Promise<void> {
  await prisma.user.update({
    where: { id: target.id },
    data: { banned: true, banReason: "earlier", banExpires: null },
  });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  sinkFailure.error = null;
  await resetDatabase();
  admin = await createUser({ email: "admin@a.example", role: "admin" });
  superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  target = await createUser({ email: "target@both.example" });
  owner = await createUser({ email: "owner@both.example" });
  await prisma.account.create({
    data: {
      userId: target.id,
      accountId: target.id,
      providerId: "credential",
      password: await hashPassword(OLD_PASSWORD),
    },
  });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: owner.id, role: "owner" },
      { userId: admin.id, role: "member" },
      { userId: target.id, role: "member" },
    ],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: owner.id, role: "owner" },
      { userId: target.id, role: "member" },
    ],
  });
  headerStore.current = new Headers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("the account row of a profile change", () => {
  it("names the written field, never its value, and leaves both organizations' audit logs empty", async () => {
    await auth.api.updateUser({
      body: { name: "Anna" },
      headers: await headersFor(target, orgA),
    });

    const rows = await accountRows();
    expect(rows).toEqual([
      {
        subjectUserId: target.id,
        actorUserId: target.id,
        impersonatedBy: null,
        action: "account.profile_updated",
        oldData: null,
        newData: { fields: ["name"] },
        channel: "WEB",
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain("Anna");
    expect(await organizationRows()).toEqual([]);
  });

  it("of a user without an active organization is stored, with every field name and no value", async () => {
    await auth.api.updateUser({
      body: { name: "Anna", image: IMAGE },
      headers: await headersFor(target, null),
    });

    const rows = await accountRows();
    expect(rows).toMatchObject([
      { subjectUserId: target.id, newData: { fields: ["image", "name"] } },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/anna/i);
  });

  it("made while impersonating keeps the user as actor and names the administrator", async () => {
    await auth.api.updateUser({
      body: { name: "Anna" },
      headers: await headersFor(target, orgA, superadmin.id),
    });

    expect(await accountRows()).toEqual([
      {
        subjectUserId: target.id,
        actorUserId: target.id,
        impersonatedBy: superadmin.id,
        action: "account.profile_updated",
        oldData: null,
        newData: { fields: ["name"] },
        channel: "WEB",
      },
    ]);
  });

  it("made twice is stored twice", async () => {
    const headers = await headersFor(target, orgA);

    await auth.api.updateUser({ body: { name: "Anna" }, headers });
    await auth.api.updateUser({ body: { name: "Anna" }, headers });

    expect(await accountRows()).toHaveLength(2);
  });

  it.each([
    ["without a session", "Anna", false],
    ["with a refused name", "a".repeat(101), true],
  ])("%s is not stored", async (_label, name, signedIn) => {
    const headers = signedIn ? await headersFor(target, orgA) : new Headers();

    await expect(
      auth.api.updateUser({ body: { name }, headers }),
    ).rejects.toThrow();

    expect(await accountRows()).toEqual([]);
  });

  it("is lost when the sink fails, while the change stays and the log names the subject and no value", async () => {
    const failure = new Error("db down");
    const logged = vi
      .spyOn(logger, "error")
      .mockImplementation(() => undefined);
    const headers = await headersFor(target, orgA);
    sinkFailure.error = failure;

    await auth.api.updateUser({ body: { name: "Anna" }, headers });

    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: target.id },
        select: { name: true },
      }),
    ).toEqual({ name: "Anna" });
    expect(logged.mock.calls).toEqual([
      [
        "trackAudit failed",
        {
          action: "account.profile_updated",
          organizationId: null,
          subjectUserId: target.id,
          error: failure,
        },
      ],
    ]);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("Anna");
    expect(await accountRows()).toEqual([]);
  });
});

describe("the account row of a password change", () => {
  it("made while signed in stores the method and the revoked sessions, never a password", async () => {
    await auth.api.changePassword({
      body: {
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      },
      headers: await headersFor(target, orgA),
    });

    const rows = await accountRows();
    expect(rows).toEqual([
      {
        subjectUserId: target.id,
        actorUserId: target.id,
        impersonatedBy: null,
        action: "account.password_changed",
        oldData: null,
        newData: { method: "change", otherSessionsRevoked: true },
        channel: "WEB",
      },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/old-pass-1|new-pass-123/);
    expect(await organizationRows()).toEqual([]);
  });

  it("made through the reset link stores the method reset", async () => {
    const url = await createPasswordResetUrl(target.id);
    const token = /\/reset-password\/([^?]+)\?/.exec(url)?.[1] ?? "";

    await auth.api.resetPassword({
      body: { newPassword: NEW_PASSWORD, token },
    });

    expect(await accountRows()).toMatchObject([
      {
        subjectUserId: target.id,
        actorUserId: target.id,
        action: "account.password_changed",
        newData: { method: "reset", otherSessionsRevoked: true },
      },
    ]);
  });

  it("refused for a wrong current password is not stored", async () => {
    await expect(
      auth.api.changePassword({
        body: { currentPassword: "not-the-one-0", newPassword: NEW_PASSWORD },
        headers: await headersFor(target, orgA),
      }),
    ).rejects.toThrow();

    expect(await accountRows()).toEqual([]);
  });
});

interface AdminCase {
  command: string;
  suspended: boolean;
  run: () => Promise<{ success: boolean }>;
  action: string;
  oldData: unknown;
  newData: unknown;
  inOrganization: boolean;
}

const ADMIN_CASES: AdminCase[] = [
  {
    command: "users.set-role",
    suspended: false,
    run: () => setUserRoleCommand({ userId: target.id, role: "admin" }),
    action: "user.role_changed",
    oldData: { role: "user" },
    newData: { role: "admin" },
    inOrganization: false,
  },
  {
    command: "users.ban",
    suspended: false,
    run: () =>
      banUserCommand({
        userId: target.id,
        reason: "Spam",
        duration: "indefinite",
      }),
    action: "user.suspended",
    oldData: null,
    newData: { reason: "Spam", expiresAt: null },
    inOrganization: true,
  },
  {
    command: "users.unban",
    suspended: true,
    run: () => unbanUserCommand({ userId: target.id }),
    action: "user.unsuspended",
    oldData: null,
    newData: null,
    inOrganization: true,
  },
  {
    command: "users.revoke-sessions",
    suspended: false,
    run: () => revokeUserSessionsCommand({ userId: target.id }),
    action: "user.sessions_revoked",
    oldData: null,
    newData: null,
    inOrganization: true,
  },
  {
    command: "users.send-password-reset",
    suspended: false,
    run: () => sendPasswordResetCommand({ userId: target.id }),
    action: "user.password_reset_sent",
    oldData: null,
    newData: null,
    inOrganization: true,
  },
];

describe.each(ADMIN_CASES)("the account row of $command", (testCase) => {
  it("is stored once next to the unchanged organization audit of the admin's organization", async () => {
    if (testCase.suspended) {
      await suspendTarget();
    }
    const logged = vi.spyOn(logger, "error");
    await signIn(admin, orgA);

    expect((await testCase.run()).success).toBe(true);

    expect(await accountRows()).toEqual([
      {
        subjectUserId: target.id,
        actorUserId: admin.id,
        impersonatedBy: null,
        action: testCase.action,
        oldData: testCase.oldData,
        newData: testCase.newData,
        channel: "WEB",
      },
    ]);
    expect(await organizationRows()).toEqual(
      testCase.inOrganization
        ? [
            {
              organizationId: orgA.id,
              userId: admin.id,
              action: testCase.action,
            },
          ]
        : [],
    );
    expect(logged).not.toHaveBeenCalled();
  });

  it("is not stored when a user without a global role calls the command", async () => {
    if (testCase.suspended) {
      await suspendTarget();
    }
    await signIn(owner, orgA);

    expect((await testCase.run()).success).toBe(false);

    expect(await accountRows()).toEqual([]);
  });
});

describe("the account row of a removal", () => {
  it("has no subject, names the removed id and replaces the history of the removed user", async () => {
    await auth.api.updateUser({
      body: { name: "Anna" },
      headers: await headersFor(target, orgA),
    });
    await signIn(admin, orgA);

    expect((await removeUserCommand({ userId: target.id })).success).toBe(true);

    expect(await accountRows()).toEqual([
      {
        subjectUserId: null,
        actorUserId: admin.id,
        impersonatedBy: null,
        action: "user.removed",
        oldData: null,
        newData: { userId: target.id },
        channel: "WEB",
      },
    ]);
    expect(await organizationRows()).toEqual([
      { organizationId: orgA.id, userId: admin.id, action: "member.removed" },
      { organizationId: orgA.id, userId: admin.id, action: "user.removed" },
      { organizationId: orgB.id, userId: admin.id, action: "member.removed" },
    ]);
  });

  it("made by the admin:remove script is stored once without an actor, next to one membership and one user row per organization", async () => {
    const logged = vi.spyOn(logger, "error");

    await adminRemove({
      email: "target@both.example",
      yes: true,
      confirm: async () => false,
    });

    const rows = await accountRows();
    expect(rows).toEqual([
      {
        subjectUserId: null,
        actorUserId: null,
        impersonatedBy: null,
        action: "user.removed",
        oldData: null,
        newData: { userId: target.id },
        channel: "WEB",
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain("target@both.example");
    expect(await organizationRows()).toEqual([
      { organizationId: orgA.id, userId: null, action: "member.removed" },
      { organizationId: orgA.id, userId: null, action: "user.removed" },
      { organizationId: orgB.id, userId: null, action: "member.removed" },
      { organizationId: orgB.id, userId: null, action: "user.removed" },
    ]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("is not stored when the removal is refused", async () => {
    await signIn(admin, orgA);

    expect(await removeUserCommand({ userId: admin.id })).toMatchObject({
      success: false,
      code: "users.self",
    });

    expect(await accountRows()).toEqual([]);
  });
});

describe("account rows and the audit view of an organization", () => {
  it("no organization of the user lists the account row, and reading it needs no organization filter", async () => {
    await auth.api.updateUser({
      body: { name: "Anna" },
      headers: await headersFor(target, orgA),
    });

    for (const organization of [orgA, orgB]) {
      await signIn(owner, organization);
      const view = await listAuditLogsQuery({});
      expect(view.items).toEqual([]);
      expect(view.totalItems).toBe(0);
    }
    await expect(prisma.accountAuditLog.findMany({})).resolves.toHaveLength(1);
  });
});
