import { serializeSignedCookie } from "better-call";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { AuditEvent } from "@/shared/lib/audit";

const { headerStore } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
}));

vi.mock("@/gato.config", () => ({
  default: {
    auth: { twoFactor: true },
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/users/__tests__/request-locale-translations"))
      .requestLocaleIntlServer,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("../audit-sink", () => ({
  // WHY: the registry imports the sink while audit.ts loads, so importing the writer in the
  // mock factory would wait for itself.
  auditSink: async (event: AuditEvent) => {
    const { writeAuditLog } = await import("../services/write-audit-log");
    await writeAuditLog(event);
  },
}));

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { resetTwoFactorCommand } from "@/features/users/services/commands/reset-two-factor-command";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import { adminResetTwoFactor } from "../../../../scripts/lib/admin-reset-two-factor";

const PASSWORD = "Password-123";

let admin: { id: string };
let anna: { id: string };
let orgA: { id: string };
let mails: MailCapture;

async function signInAdmin(): Promise<void> {
  const { id } = await createSession({
    userId: admin.id,
    activeOrganizationId: orgA.id,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  headerStore.current = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function accountRows() {
  return prisma.accountAuditLog.findMany({
    omit: { id: true, createdAt: true },
  });
}

function organizationRows() {
  return withoutTenantScope("test assertion", () =>
    prisma.auditLog.findMany({ omit: { id: true, createdAt: true } }),
  );
}

function accountRow(actorUserId: string | null) {
  return {
    subjectUserId: anna.id,
    actorUserId,
    impersonatedBy: null,
    action: "user.two_factor_reset",
    oldData: null,
    newData: null,
    channel: "WEB",
  };
}

beforeEach(async () => {
  mails = captureMail();
  await resetDatabase();
  admin = await createUser({ email: "admin@a.example", role: "admin" });
  anna = await createPasswordUser({
    email: "anna@example.com",
    password: PASSWORD,
    factor: "on",
  });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: anna.id, role: "owner" }],
  });
});

afterEach(() => {
  mails.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the audit of a two-factor reset", () => {
  it("by an admin is one account row and one row of the admin's organization", async () => {
    await signInAdmin();

    expect((await resetTwoFactorCommand({ userId: anna.id })).success).toBe(
      true,
    );

    expect(await accountRows()).toEqual([accountRow(admin.id)]);
    expect(await organizationRows()).toEqual([
      expect.objectContaining({
        organizationId: orgA.id,
        userId: admin.id,
        action: "user.two_factor_reset",
        entityType: "user",
        entityId: anna.id,
        oldData: null,
        newData: null,
        serviceMode: false,
        impersonatedBy: null,
      }),
    ]);
  });

  it("sends the mail directly even with a job queue installed, so that a failure reaches the admin", async () => {
    await signInAdmin();

    await resetTwoFactorCommand({ userId: anna.id });

    expect(mails.sent.map(({ to, delivery }) => ({ to, delivery }))).toEqual([
      { to: "anna@example.com", delivery: "direct" },
    ]);
  });

  it("of a user without the factor stores nothing", async () => {
    const basia = await createPasswordUser({
      email: "basia@example.com",
      password: PASSWORD,
      factor: "none",
    });
    await signInAdmin();

    expect((await resetTwoFactorCommand({ userId: basia.id })).success).toBe(
      false,
    );

    expect(await accountRows()).toEqual([]);
    expect(await organizationRows()).toEqual([]);
  });

  it("by the server script is one account row without an actor and no organization row", async () => {
    await adminResetTwoFactor({
      email: "anna@example.com",
      yes: true,
      confirm: async () => false,
    });

    expect(await accountRows()).toEqual([accountRow(null)]);
    expect(await organizationRows()).toEqual([]);
  });
});
