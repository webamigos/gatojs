import { existsSync } from "node:fs";
import { resolve } from "node:path";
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
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(async () => ({ data: null })),
  sendPasswordResetEmail: vi.fn(async () => undefined),
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
}));

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { banUserCommand } from "../services/commands/ban-user-command";

const auditLogsInstalled = existsSync(
  resolve(process.cwd(), "src/features/audit-logs"),
);

let world: {
  a1: { id: string };
  u1: { id: string };
  org1: { id: string };
  org2: { id: string };
};

async function headersFor(userId: string, organizationId: string) {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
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
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

beforeEach(async () => {
  await resetDatabase();
  const a1 = await createUser({ email: "a1@org1.example", role: "admin" });
  const u1 = await createUser({ email: "u1@both.example" });
  const org1 = await createOrganization({
    name: "Org 1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: a1.id, role: "member" },
      { userId: u1.id, role: "member" },
    ],
  });
  const org2 = await createOrganization({
    name: "Org 2",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: u1.id, role: "member" }],
  });
  world = { a1, u1, org1, org2 };
  headerStore.current = await headersFor(a1.id, org1.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.skipIf(!auditLogsInstalled)("audit rows of a ban", () => {
  it("a ban by a1 while org-1 is active writes one user.suspended row in org-1 and none in org-2", async () => {
    const result = await banUserCommand({
      userId: world.u1.id,
      reason: "chargeback abuse",
    });

    expect(result).toMatchObject({ success: true });
    const rows = await withoutTenantScope("test assertion", () =>
      prisma.auditLog.findMany({ where: { action: "user.suspended" } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: world.org1.id,
      userId: world.a1.id,
      entityType: "user",
      entityId: world.u1.id,
    });
    expect(
      rows.filter((row) => row.organizationId === world.org2.id),
    ).toHaveLength(0);
  });
});
