import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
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

async function organizationWithMembers(count: number) {
  const users = await prisma.user.createManyAndReturn({
    data: Array.from({ length: count }, (_unused, index) => ({
      email: `member-${index}@a.example`,
      name: `Member ${index}`,
      emailVerified: true,
    })),
    select: { id: true },
  });
  const organization = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: users.map(({ id }, index) => ({
      userId: id,
      role: index === 0 ? "owner" : "member",
    })),
  });
  return { id: organization.id, ownerId: users[0]?.id ?? "" };
}

describe("the default organization member limit on real better-auth", () => {
  it("lets the 101st member join by invitation", async () => {
    const organization = await organizationWithMembers(100);
    const invitee = await createUser({ email: "invitee@example.com" });
    const invitation = await createInvitation({
      organizationId: organization.id,
      inviterId: organization.ownerId,
      email: "invitee@example.com",
      expiresAt: inAnHour(),
    });

    await auth.api.acceptInvitation({
      headers: await headersFor(invitee.id, null),
      body: { invitationId: invitation.id },
    });

    expect(await memberCountOf(organization.id)).toBe(101);
    expect(
      await prisma.member.findMany({
        where: { userId: invitee.id },
        select: { organizationId: true, role: true },
      }),
    ).toEqual([{ organizationId: organization.id, role: "member" }]);
  });

  it("list-members without a limit returns 100 of 101 members", async () => {
    const organization = await organizationWithMembers(101);

    const result = await auth.api.listMembers({
      headers: await headersFor(organization.ownerId, organization.id),
      query: { organizationId: organization.id },
    });

    expect(result.members).toHaveLength(100);
    expect(result.total).toBe(101);
  });

  it("get-full-organization returns 100 of 101 members", async () => {
    const organization = await organizationWithMembers(101);

    const result = await auth.api.getFullOrganization({
      headers: await headersFor(organization.ownerId, organization.id),
      query: { organizationId: organization.id },
    });

    expect(result?.members).toHaveLength(100);
  });
});
