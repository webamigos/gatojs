import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "pl"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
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

import { banUserCommand } from "@/features/users/services/commands/ban-user-command";
import { removeUserCommand } from "@/features/users/services/commands/remove-user-command";
import { revokeUserSessionsCommand } from "@/features/users/services/commands/revoke-user-sessions-command";
import { sendPasswordResetCommand } from "@/features/users/services/commands/send-password-reset-command";
import { setUserRoleCommand } from "@/features/users/services/commands/set-user-role-command";
import { unbanUserCommand } from "@/features/users/services/commands/unban-user-command";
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

type Ids = { id: string };

let orgA: Ids;
let orgB: Ids;
let admin: Ids;
let superadmin: Ids;
let target: Ids;

async function signIn(user: Ids, organization: Ids): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  headerStore.current = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function userAuditRows() {
  return withoutTenantScope("test assertion", () =>
    prisma.auditLog.findMany({
      where: { entityType: "user" },
      omit: { id: true, createdAt: true },
      orderBy: { organization: { createdAt: "asc" } },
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
  await resetDatabase();
  admin = await createUser({ email: "admin@a.example", role: "admin" });
  superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  target = await createUser({ email: "target@both.example" });
  const owner = await createUser({ email: "owner@both.example" });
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
});

afterAll(async () => {
  await prisma.$disconnect();
});

interface AuditCase {
  command: string;
  suspended: boolean;
  run: (confirmation?: unknown) => Promise<{ success: boolean }>;
  action: string;
  newData: unknown;
}

const CASES: AuditCase[] = [
  {
    command: "users.ban",
    suspended: false,
    run: (confirmation) =>
      banUserCommand(
        { userId: target.id, reason: "Spam", duration: "indefinite" },
        confirmation,
      ),
    action: "user.suspended",
    newData: { reason: "Spam", expiresAt: null },
  },
  {
    command: "users.unban",
    suspended: true,
    run: (confirmation) =>
      unbanUserCommand({ userId: target.id }, confirmation),
    action: "user.unsuspended",
    newData: null,
  },
  {
    command: "users.remove",
    suspended: false,
    run: (confirmation) =>
      removeUserCommand({ userId: target.id }, confirmation),
    action: "user.removed",
    newData: null,
  },
  {
    command: "users.revoke-sessions",
    suspended: false,
    run: (confirmation) =>
      revokeUserSessionsCommand({ userId: target.id }, confirmation),
    action: "user.sessions_revoked",
    newData: null,
  },
  {
    command: "users.send-password-reset",
    suspended: false,
    run: (confirmation) =>
      sendPasswordResetCommand({ userId: target.id }, confirmation),
    action: "user.password_reset_sent",
    newData: null,
  },
];

describe.each(CASES)(
  "$command through the generated registry: the audit row",
  (testCase) => {
    beforeEach(async () => {
      if (testCase.suspended) {
        await suspendTarget();
      }
    });

    it("is stored once, with every field, in the admin's organization and not in the target's other one", async () => {
      const logged = vi.spyOn(logger, "error");
      await signIn(admin, orgA);

      const result = await testCase.run();

      expect(result.success).toBe(true);
      expect(await userAuditRows()).toEqual([
        {
          organizationId: orgA.id,
          userId: admin.id,
          action: testCase.action,
          entityType: "user",
          entityId: target.id,
          oldData: null,
          newData: testCase.newData,
          channel: "WEB",
          credentialId: null,
          correlationId: null,
          serviceMode: false,
          impersonatedBy: null,
        },
      ]);
      expect(logged).not.toHaveBeenCalled();
    });

    it("of a superadmin in service mode is stored once in the entered organization with the service mode", async () => {
      await signIn(superadmin, orgB);

      const result = await testCase.run({
        serviceModeConfirmed: true,
        organizationId: orgB.id,
      });

      expect(result.success).toBe(true);
      expect(await userAuditRows()).toEqual([
        {
          organizationId: orgB.id,
          userId: superadmin.id,
          action: testCase.action,
          entityType: "user",
          entityId: target.id,
          oldData: null,
          newData: testCase.newData,
          channel: "WEB",
          credentialId: null,
          correlationId: null,
          serviceMode: true,
          impersonatedBy: null,
        },
      ]);
    });
  },
);

describe("changes without an organization audit row", () => {
  it("a role change stores none in any organization", async () => {
    await signIn(admin, orgA);

    const result = await setUserRoleCommand({
      userId: target.id,
      role: "admin",
    });

    expect(result.success).toBe(true);
    expect(await userAuditRows()).toEqual([]);
  });

  it("a refused suspension stores none", async () => {
    await suspendTarget();
    await signIn(admin, orgA);

    const result = await banUserCommand({
      userId: target.id,
      reason: "Spam",
    });

    expect(result).toMatchObject({
      success: false,
      code: "users.already-suspended",
    });
    expect(await userAuditRows()).toEqual([]);
  });
});

describe("the admin:remove script through the generated registry", () => {
  it("stores one user.removed row without an actor in every organization the user belonged to", async () => {
    await createOrganization({
      name: "Org C",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [{ userId: admin.id, role: "owner" }],
    });

    await adminRemove({
      email: "target@both.example",
      yes: true,
      confirm: async () => false,
    });

    const row = {
      userId: null,
      action: "user.removed",
      entityType: "user",
      entityId: target.id,
      oldData: null,
      newData: null,
      channel: "WEB",
      credentialId: null,
      correlationId: null,
      serviceMode: false,
      impersonatedBy: null,
    };
    expect(await userAuditRows()).toEqual([
      { organizationId: orgA.id, ...row },
      { organizationId: orgB.id, ...row },
    ]);
  });
});
