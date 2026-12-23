import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { organizationMemberLimit: 2 } },
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: settings,
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

async function headersFor(userId: string, organizationId: string | null) {
  const { id } = await createSession({
    userId,
    activeOrganizationId: organizationId,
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
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function memberCountOf(organizationId: string) {
  return prisma.member.count({ where: { organizationId } });
}

function inAnHour() {
  return new Date(Date.now() + 60 * 60 * 1000);
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

async function invitationTo(organizationId: string, inviterId: string) {
  return createInvitation({
    organizationId,
    inviterId,
    email: "invitee@example.com",
    expiresAt: inAnHour(),
  });
}

describe("auth.organizationMemberLimit 2 on real better-auth", () => {
  it("refuses the third member, writes no member row and keeps the invitation pending", async () => {
    const owner = await createUser({ email: "owner@a.example" });
    const second = await createUser({ email: "second@a.example" });
    const invitee = await createUser({ email: "invitee@example.com" });
    const organization = await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [
        { userId: owner.id, role: "owner" },
        { userId: second.id, role: "member" },
      ],
    });
    const invitation = await invitationTo(organization.id, owner.id);

    await expect(
      auth.api.acceptInvitation({
        headers: await headersFor(invitee.id, null),
        body: { invitationId: invitation.id },
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      body: { code: "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED" },
    });

    expect(await memberCountOf(organization.id)).toBe(2);
    expect(await prisma.member.count({ where: { userId: invitee.id } })).toBe(
      0,
    );
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: invitation.id },
        select: { status: true },
      }),
    ).toEqual({ status: "pending" });
  });

  it("counts members per organization: a full one does not block another", async () => {
    const ownerA = await createUser({ email: "owner@a.example" });
    const second = await createUser({ email: "second@a.example" });
    const ownerB = await createUser({ email: "owner@b.example" });
    const invitee = await createUser({ email: "invitee@example.com" });
    const full = await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [
        { userId: ownerA.id, role: "owner" },
        { userId: second.id, role: "member" },
      ],
    });
    const free = await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [{ userId: ownerB.id, role: "owner" }],
    });
    const invitation = await invitationTo(free.id, ownerB.id);

    await auth.api.acceptInvitation({
      headers: await headersFor(invitee.id, null),
      body: { invitationId: invitation.id },
    });

    expect(await memberCountOf(free.id)).toBe(2);
    expect(await memberCountOf(full.id)).toBe(2);
  });
});
