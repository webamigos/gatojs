import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { requestState } = vi.hoisted(() => {
  process.env.MULTI_ORG = "true";
  return { requestState: { headers: new Headers() } };
});

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { resendInvitationCommand } from "@/features/organizations/services/commands/resend-invitation-command";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let world: { ownerA: string; orgA: string; orgB: string; ownerB: string };

function auditRows() {
  return withoutTenantScope("test assertion", () =>
    prisma.auditLog.findMany({
      select: {
        organizationId: true,
        userId: true,
        action: true,
        entityType: true,
        entityId: true,
        newData: true,
      },
    }),
  );
}

beforeEach(async () => {
  await resetDatabase();
  const ownerA = await createUser({ email: "olga@a.example" });
  const ownerB = await createUser({ email: "bruno@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: ownerA.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: ownerB.id, role: "owner" }],
  });
  world = {
    ownerA: ownerA.id,
    ownerB: ownerB.id,
    orgA: orgA.id,
    orgB: orgB.id,
  };
  const session = await createSession({
    userId: ownerA.id,
    activeOrganizationId: orgA.id,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  requestState.headers = new Headers({ cookie: signed.split(";")[0] ?? "" });
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("the audit log of an invitation sent again", () => {
  it("has one invitation.resent row in the organization of the invitation", async () => {
    const { id } = await createInvitation({
      organizationId: world.orgA,
      inviterId: world.ownerA,
      email: "bob@example.com",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    expect(await resendInvitationCommand({ invitationId: id })).toMatchObject({
      success: true,
    });

    expect(await auditRows()).toEqual([
      {
        organizationId: world.orgA,
        userId: world.ownerA,
        action: "invitation.resent",
        entityType: "invitation",
        entityId: id,
        newData: { email: "bob@example.com", role: "member" },
      },
    ]);
  });

  it("stays empty when the invitation belongs to another organization", async () => {
    const { id } = await createInvitation({
      organizationId: world.orgB,
      inviterId: world.ownerB,
      email: "bob@example.com",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    expect(await resendInvitationCommand({ invitationId: id })).toMatchObject({
      success: false,
      code: "organizations.invitation-not-pending",
    });
    expect(await auditRows()).toEqual([]);
  });
});
