import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/modules.data.generated", async () => {
  const { roleAssignmentModules } =
    await import("./role-assignment-registry-mock");
  return { modules: roleAssignmentModules({}) };
});
vi.mock("@/server-registry.generated", async () => {
  const { roleAssignmentServerRegistry } =
    await import("./role-assignment-registry-mock");
  return roleAssignmentServerRegistry({});
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { receivedEvents } from "./role-assignment-registry-mock";

interface Actor {
  userId: string;
  memberId: string;
  headers: Headers;
}

let world: {
  orgA: { id: string };
  orgB: { id: string };
  owner: Actor;
  admin: Actor;
  plainMember: Actor;
  target: { memberId: string };
  ownerB: Actor;
  targetB: { memberId: string };
};

async function headersFor(sessionId: string): Promise<Headers> {
  const session = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    session.token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function addMember(
  organizationId: string,
  email: string,
  role: string,
): Promise<Actor> {
  const user = await createUser({ email });
  const member = await prisma.member.create({
    data: { organizationId, userId: user.id, role },
    select: { id: true },
  });
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organizationId,
  });
  return {
    userId: user.id,
    memberId: member.id,
    headers: await headersFor(session.id),
  };
}

async function postToAuth(
  path: string,
  headers: Headers,
  body: unknown,
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", "http://localhost:3000");
  const response = await auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  );
  const text = await response.text();
  return {
    status: response.status,
    body:
      text.length > 0 ? (JSON.parse(text) as Record<string, unknown>) : null,
  };
}

function updateRole(actor: Actor, body: Record<string, unknown>) {
  return postToAuth("/organization/update-member-role", actor.headers, body);
}

function invite(actor: Actor, body: Record<string, unknown>) {
  return postToAuth("/organization/invite-member", actor.headers, body);
}

async function storedRole(memberId: string): Promise<string> {
  const member = await prisma.member.findUniqueOrThrow({
    where: { id: memberId },
    select: { role: true },
  });
  return member.role;
}

function invitationRows() {
  return prisma.invitation.findMany({
    select: { organizationId: true, email: true, role: true },
  });
}

function roleChangedEvents() {
  return receivedEvents.filter(
    (event) => event.name === "organizations.member-role-changed",
  );
}

beforeEach(async () => {
  receivedEvents.length = 0;
  await resetDatabase();
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
  world = {
    orgA,
    orgB,
    owner: await addMember(orgA.id, "owner@a.example", "owner"),
    admin: await addMember(orgA.id, "admin@a.example", "admin"),
    plainMember: await addMember(orgA.id, "plain@a.example", "member"),
    target: await addMember(orgA.id, "target@a.example", "member"),
    ownerB: await addMember(orgB.id, "owner@b.example", "owner"),
    targetB: await addMember(orgB.id, "target@b.example", "member"),
  };
  receivedEvents.length = 0;
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("role assignment without organizationRoles on real better-auth", () => {
  it.each(["member", "admin"])("lets an admin invite as %s", async (role) => {
    const response = await invite(world.admin, {
      email: `new-${role}@example.com`,
      role,
    });

    expect(response.status).toBe(200);
    expect(await invitationRows()).toEqual([
      {
        organizationId: world.orgA.id,
        email: `new-${role}@example.com`,
        role,
      },
    ]);
  });

  it("lets an admin set a member to admin and emits the role change", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.target.memberId,
      role: "admin",
    });

    expect(response.status).toBe(200);
    expect(await storedRole(world.target.memberId)).toBe("admin");
    expect(roleChangedEvents()).toMatchObject([
      {
        organizationId: world.orgA.id,
        payload: { previousRole: "member", role: "admin" },
      },
    ]);
  });

  it("lets the owner set an admin back to member", async () => {
    const response = await updateRole(world.owner, {
      memberId: world.admin.memberId,
      role: "member",
    });

    expect(response.status).toBe(200);
    expect(await storedRole(world.admin.memberId)).toBe("member");
  });

  it("refuses an admin setting a member to owner with 403 ROLE_NOT_ASSIGNABLE", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.target.memberId,
      role: "owner",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.target.memberId)).toBe("member");
  });

  it("refuses the owner setting a member to owner with 403 ROLE_NOT_ASSIGNABLE and emits nothing", async () => {
    const response = await updateRole(world.owner, {
      memberId: world.target.memberId,
      role: "owner",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.target.memberId)).toBe("member");
    expect(roleChangedEvents()).toEqual([]);
  });

  it("refuses the owner inviting as owner with 403 ROLE_NOT_ASSIGNABLE and stores nothing", async () => {
    const response = await invite(world.owner, {
      email: "new@example.com",
      role: "owner",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await invitationRows()).toEqual([]);
  });

  it("refuses a member inviting as member with ROLE_NOT_ASSIGNABLE", async () => {
    const response = await invite(world.plainMember, {
      email: "new@example.com",
      role: "member",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await invitationRows()).toEqual([]);
  });

  it("refuses a custom role name of F as INVALID_ORGANIZATION_ROLE", async () => {
    const response = await invite(world.owner, {
      email: "new@example.com",
      role: "accountant",
    });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: "INVALID_ORGANIZATION_ROLE" });
    expect(await invitationRows()).toEqual([]);
  });

  it("refuses an admin of A changing a member of B by id with 403 ROLE_NOT_ASSIGNABLE", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.targetB.memberId,
      role: "member",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.targetB.memberId)).toBe("member");
  });
});
