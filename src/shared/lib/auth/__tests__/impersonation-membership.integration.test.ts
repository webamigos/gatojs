import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

let world: {
  superadminId: string;
  ownerId: string;
  organizationId: string;
  memberId: string;
  invitationId: string;
};

async function ownerCookie(impersonatedBy: string | null): Promise<string> {
  const token = "token-of-the-owner";
  await prisma.session.create({
    data: {
      userId: world.ownerId,
      token,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      activeOrganizationId: world.organizationId,
      impersonatedBy,
    },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

function post(path: string, cookie: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    }),
  );
}

function storedMember() {
  return prisma.member.findUnique({
    where: { id: world.memberId },
    select: { role: true, organizationId: true },
  });
}

function storedInvitation() {
  return prisma.invitation.findUnique({
    where: { id: world.invitationId },
    select: { status: true, email: true },
  });
}

beforeEach(async () => {
  await resetDatabase();
  const superadmin = await createUser({
    email: "service@example.com",
    role: "superadmin",
  });
  const owner = await createUser({ email: "owner@a.example", role: "admin" });
  const member = await createUser({ email: "member@a.example" });
  const organization = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: owner.id, role: "owner" },
      { userId: member.id, role: "member" },
    ],
  });
  const memberRow = await prisma.member.findFirstOrThrow({
    where: { organizationId: organization.id, userId: member.id },
    select: { id: true },
  });
  const invitation = await createInvitation({
    organizationId: organization.id,
    inviterId: owner.id,
    email: "invited@a.example",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  world = {
    superadminId: superadmin.id,
    ownerId: owner.id,
    organizationId: organization.id,
    memberId: memberRow.id,
    invitationId: invitation.id,
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an owner's session used by an administrator", () => {
  it.each([
    ["the member id", () => world.memberId],
    ["the email", () => "member@a.example"],
  ])("cannot remove a member by %s", async (_label, memberIdOrEmail) => {
    const cookie = await ownerCookie(world.superadminId);

    const response = await post("/organization/remove-member", cookie, {
      memberIdOrEmail: memberIdOrEmail(),
      organizationId: world.organizationId,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
      message: "This action is not available while you act as another user",
    });
    expect(await storedMember()).toEqual({
      role: "member",
      organizationId: world.organizationId,
    });
  });

  it("cannot cancel an invitation", async () => {
    const cookie = await ownerCookie(world.superadminId);

    const response = await post("/organization/cancel-invitation", cookie, {
      invitationId: world.invitationId,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
      message: "This action is not available while you act as another user",
    });
    expect(await storedInvitation()).toEqual({
      status: "pending",
      email: "invited@a.example",
    });
  });
});

describe("an owner in their own session", () => {
  it("removes a member", async () => {
    const cookie = await ownerCookie(null);

    const response = await post("/organization/remove-member", cookie, {
      memberIdOrEmail: world.memberId,
      organizationId: world.organizationId,
    });

    expect(response.status).toBe(200);
    expect(await storedMember()).toBeNull();
  });

  it("cancels an invitation", async () => {
    const cookie = await ownerCookie(null);

    const response = await post("/organization/cancel-invitation", cookie, {
      invitationId: world.invitationId,
    });

    expect(response.status).toBe(200);
    expect(await storedInvitation()).toEqual({
      status: "canceled",
      email: "invited@a.example",
    });
  });
});
