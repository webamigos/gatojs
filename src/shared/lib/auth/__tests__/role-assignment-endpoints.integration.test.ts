import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/gato.config", async () => ({
  default: {
    ...(await import("./member-role-fixture")).F,
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("@/modules.data.generated", async () => {
  const { roleAssignmentModules } =
    await import("./role-assignment-registry-mock");
  const { F } = await import("./member-role-fixture");
  return { modules: roleAssignmentModules(F) };
});
vi.mock("@/server-registry.generated", async () => {
  const { roleAssignmentServerRegistry } =
    await import("./role-assignment-registry-mock");
  const { F } = await import("./member-role-fixture");
  return roleAssignmentServerRegistry(F);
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
  filesAdmin: Actor;
  accountant: Actor;
  plainMember: Actor;
  target: { memberId: string };
  filesAdminTarget: { memberId: string };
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
    filesAdmin: await addMember(orgA.id, "files@a.example", "files-admin"),
    accountant: await addMember(orgA.id, "accountant@a.example", "accountant"),
    plainMember: await addMember(orgA.id, "plain@a.example", "member"),
    target: await addMember(orgA.id, "target@a.example", "member"),
    filesAdminTarget: await addMember(
      orgA.id,
      "files-target@a.example",
      "files-admin",
    ),
    ownerB: await addMember(orgB.id, "owner@b.example", "owner"),
    targetB: await addMember(orgB.id, "target@b.example", "member"),
  };
  receivedEvents.length = 0;
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("update-member-role under F on real better-auth", () => {
  it("refuses an admin setting a member to accountant with 403 ROLE_NOT_ASSIGNABLE, keeps the row and emits nothing", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.target.memberId,
      role: "accountant",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.target.memberId)).toBe("member");
    expect(roleChangedEvents()).toEqual([]);
  });

  it("lets an admin set a member to office-admin and emits the role change", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.target.memberId,
      role: "office-admin",
    });

    expect(response.status).toBe(200);
    expect(await storedRole(world.target.memberId)).toBe("office-admin");
    expect(roleChangedEvents()).toMatchObject([
      {
        organizationId: world.orgA.id,
        payload: {
          memberId: world.target.memberId,
          previousRole: "member",
          role: "office-admin",
        },
      },
    ]);
  });

  it("lets the owner set a member to files-admin and emits previousRole member, role files-admin", async () => {
    const response = await updateRole(world.owner, {
      memberId: world.target.memberId,
      role: "files-admin",
    });

    expect(response.status).toBe(200);
    expect(await storedRole(world.target.memberId)).toBe("files-admin");
    expect(roleChangedEvents()).toMatchObject([
      {
        organizationId: world.orgA.id,
        actorUserId: world.owner.userId,
        payload: {
          memberId: world.target.memberId,
          previousRole: "member",
          role: "files-admin",
        },
      },
    ]);
  });

  it("lets the owner set a member to the owner-only trusted-admin", async () => {
    const response = await updateRole(world.owner, {
      memberId: world.target.memberId,
      role: "trusted-admin",
    });

    expect(response.status).toBe(200);
    expect(await storedRole(world.target.memberId)).toBe("trusted-admin");
  });

  it("lets a files-admin set a member to accountant", async () => {
    const response = await updateRole(world.filesAdmin, {
      memberId: world.target.memberId,
      role: "accountant",
    });

    expect(response.status).toBe(200);
    expect(await storedRole(world.target.memberId)).toBe("accountant");
  });

  it("refuses a files-admin setting a member to the owner-only trusted-admin", async () => {
    const response = await updateRole(world.filesAdmin, {
      memberId: world.target.memberId,
      role: "trusted-admin",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.target.memberId)).toBe("member");
  });

  it("refuses an admin demoting a files-admin, who can do more", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.filesAdminTarget.memberId,
      role: "member",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.filesAdminTarget.memberId)).toBe(
      "files-admin",
    );
  });

  it("refuses an admin changing the owner", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.owner.memberId,
      role: "admin",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.owner.memberId)).toBe("owner");
  });

  it("refuses the owner setting a member to owner with 403 ROLE_NOT_ASSIGNABLE, keeps the row and emits nothing", async () => {
    const response = await updateRole(world.owner, {
      memberId: world.target.memberId,
      role: "owner",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.target.memberId)).toBe("member");
    expect(roleChangedEvents()).toEqual([]);
  });

  it.each([
    ["a member", "plainMember"],
    ["an accountant", "accountant"],
  ] as const)(
    "refuses %s changing another member with ROLE_NOT_ASSIGNABLE",
    async (_label, key) => {
      const response = await updateRole(world[key], {
        memberId: world.target.memberId,
        role: "member",
      });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
      expect(await storedRole(world.target.memberId)).toBe("member");
    },
  );

  it.each([
    ["boss", "boss"],
    ["admin,member", "admin,member"],
    ["the list admin+member", ["admin", "member"]],
    ["Office-admin", "Office-admin"],
    ["office-admin with a trailing space", "office-admin "],
  ])(
    "refuses the owner setting %s with 400 INVALID_ORGANIZATION_ROLE",
    async (_label, role) => {
      const response = await updateRole(world.owner, {
        memberId: world.target.memberId,
        role,
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: "INVALID_ORGANIZATION_ROLE",
      });
      expect(await storedRole(world.target.memberId)).toBe("member");
      expect(roleChangedEvents()).toEqual([]);
    },
  );

  it("refuses a request without a session with 401 and keeps the row", async () => {
    const response = await postToAuth(
      "/organization/update-member-role",
      new Headers(),
      {
        memberId: world.target.memberId,
        role: "office-admin",
        organizationId: world.orgA.id,
      },
    );

    expect(response.status).toBe(401);
    expect(await storedRole(world.target.memberId)).toBe("member");
  });
});

describe("invite-member under F on real better-auth", () => {
  it("lets an admin invite as office-admin and stores the invitation role", async () => {
    const response = await invite(world.admin, {
      email: "new@example.com",
      role: "office-admin",
    });

    expect(response.status).toBe(200);
    expect(await invitationRows()).toEqual([
      {
        organizationId: world.orgA.id,
        email: "new@example.com",
        role: "office-admin",
      },
    ]);
  });

  it.each(["accountant", "files-admin", "trusted-admin"])(
    "refuses an admin inviting as %s with 403 ROLE_NOT_ASSIGNABLE and stores nothing",
    async (role) => {
      const response = await invite(world.admin, {
        email: "new@example.com",
        role,
      });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
      expect(await invitationRows()).toEqual([]);
    },
  );

  it("lets the owner invite as accountant", async () => {
    const response = await invite(world.owner, {
      email: "new@example.com",
      role: "accountant",
    });

    expect(response.status).toBe(200);
    expect(await invitationRows()).toEqual([
      {
        organizationId: world.orgA.id,
        email: "new@example.com",
        role: "accountant",
      },
    ]);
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

  it.each([
    ["boss", "boss"],
    ["the list admin+member", ["admin", "member"]],
    ["admin,member", "admin,member"],
    ["Accountant", "Accountant"],
    [" member", " member"],
  ])(
    "refuses an invitation with %s with 400 INVALID_ORGANIZATION_ROLE and stores nothing",
    async (_label, role) => {
      const response = await invite(world.owner, {
        email: "new@example.com",
        role,
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: "INVALID_ORGANIZATION_ROLE",
      });
      expect(await invitationRows()).toEqual([]);
    },
  );

  it("refuses the same forbidden invitation twice and stores nothing", async () => {
    const first = await invite(world.admin, {
      email: "new@example.com",
      role: "accountant",
    });
    const second = await invite(world.admin, {
      email: "new@example.com",
      role: "accountant",
    });

    expect(first.status).toBe(403);
    expect(second.status).toBe(403);
    expect(await invitationRows()).toEqual([]);
  });
});

describe("role assignment isolation between organizations", () => {
  it("refuses an admin of A changing a member of B by id with 403 ROLE_NOT_ASSIGNABLE", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.targetB.memberId,
      role: "office-admin",
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.targetB.memberId)).toBe("member");
    expect(roleChangedEvents()).toEqual([]);
  });

  it("refuses an admin of A changing a member of B with B named in the body", async () => {
    const response = await updateRole(world.admin, {
      memberId: world.targetB.memberId,
      role: "member",
      organizationId: world.orgB.id,
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await storedRole(world.targetB.memberId)).toBe("member");
  });

  it("refuses an admin of A inviting into B named in the body and stores nothing in B", async () => {
    const response = await invite(world.admin, {
      email: "new@example.com",
      role: "member",
      organizationId: world.orgB.id,
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await invitationRows()).toEqual([]);
  });

  it("an owner of B setting a member of B leaves the same user's row in A alone", async () => {
    const shared = await createUser({ email: "shared@example.com" });
    const inA = await prisma.member.create({
      data: {
        organizationId: world.orgA.id,
        userId: shared.id,
        role: "member",
      },
      select: { id: true },
    });
    const inB = await prisma.member.create({
      data: {
        organizationId: world.orgB.id,
        userId: shared.id,
        role: "member",
      },
      select: { id: true },
    });

    const response = await updateRole(world.ownerB, {
      memberId: inB.id,
      role: "accountant",
    });

    expect(response.status).toBe(200);
    expect(await storedRole(inB.id)).toBe("accountant");
    expect(await storedRole(inA.id)).toBe("member");
    expect(roleChangedEvents()).toMatchObject([
      { organizationId: world.orgB.id },
    ]);
  });
});

async function pendingInvitation(
  organizationId: string,
  email: string,
  role: string,
) {
  return prisma.invitation.create({
    data: {
      organizationId,
      inviterId: world.owner.userId,
      email,
      role,
      status: "pending",
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
    select: { id: true, expiresAt: true },
  });
}

async function invitationState(id: string) {
  return prisma.invitation.findUniqueOrThrow({
    where: { id },
    select: { role: true, status: true, expiresAt: true },
  });
}

describe("invite-member with resend under F on real better-auth", () => {
  it.each(["trusted-admin", "files-admin"])(
    "refuses an admin resending member for a pending %s invitation with 403 and leaves it untouched",
    async (stored) => {
      const pending = await pendingInvitation(
        world.orgA.id,
        "invitee@example.com",
        stored,
      );

      const response = await invite(world.admin, {
        email: "invitee@example.com",
        role: "member",
        resend: true,
      });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
      expect(await invitationState(pending.id)).toEqual({
        role: stored,
        status: "pending",
        expiresAt: pending.expiresAt,
      });
    },
  );

  it("lets an admin resend a pending office-admin invitation", async () => {
    const pending = await pendingInvitation(
      world.orgA.id,
      "invitee@example.com",
      "office-admin",
    );

    const response = await invite(world.admin, {
      email: "invitee@example.com",
      role: "member",
      resend: true,
    });

    expect(response.status).toBe(200);
    expect(await invitationState(pending.id)).toMatchObject({
      role: "office-admin",
      status: "pending",
    });
  });

  it("lets the owner resend a pending trusted-admin invitation", async () => {
    await pendingInvitation(
      world.orgA.id,
      "invitee@example.com",
      "trusted-admin",
    );

    const response = await invite(world.owner, {
      email: "invitee@example.com",
      role: "member",
      resend: true,
    });

    expect(response.status).toBe(200);
  });

  it("lets an admin of A resend member when the trusted-admin invitation for that email is in B", async () => {
    await pendingInvitation(
      world.orgB.id,
      "invitee@example.com",
      "trusted-admin",
    );

    const response = await invite(world.admin, {
      email: "invitee@example.com",
      role: "member",
      resend: true,
    });

    expect(response.status).toBe(200);
    expect(
      await prisma.invitation.findMany({
        where: { email: "invitee@example.com" },
        select: { organizationId: true, role: true },
        orderBy: { role: "asc" },
      }),
    ).toEqual([
      { organizationId: world.orgA.id, role: "member" },
      { organizationId: world.orgB.id, role: "trusted-admin" },
    ]);
  });
});

describe("invite-member with resend matches the exact address", () => {
  it.each(["ann_@example.com", "ANN_@example.com"])(
    "lets an admin resend the member invitation of %s and keeps the invitation of another address",
    async (email) => {
      const anna = await pendingInvitation(
        world.orgA.id,
        "anna@example.com",
        "trusted-admin",
      );
      const ann = await pendingInvitation(
        world.orgA.id,
        "ann_@example.com",
        "member",
      );

      const response = await invite(world.admin, {
        email,
        role: "member",
        resend: true,
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: ann.id });
      expect(await invitationState(anna.id)).toEqual({
        role: "trusted-admin",
        status: "pending",
        expiresAt: anna.expiresAt,
      });
    },
  );

  it("checks the role of the pending invitation of the same address in another letter case", async () => {
    const pending = await pendingInvitation(
      world.orgA.id,
      "ann_@example.com",
      "trusted-admin",
    );

    const response = await invite(world.admin, {
      email: "ANN_@example.com",
      role: "member",
      resend: true,
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "ROLE_NOT_ASSIGNABLE" });
    expect(await invitationState(pending.id)).toEqual({
      role: "trusted-admin",
      status: "pending",
      expiresAt: pending.expiresAt,
    });
  });
});

describe("malformed organizationId and memberId on real better-auth", () => {
  it.each([
    ["an empty string", ""],
    ["a number", 42],
    ["an object", {}],
  ])(
    "refuses %s as organizationId and stores no invitation",
    async (_label, organizationId) => {
      const response = await invite(world.admin, {
        email: "new@example.com",
        role: "office-admin",
        organizationId,
      });

      expect([400, 403]).toContain(response.status);
      expect(await invitationRows()).toEqual([]);
    },
  );

  it("refuses an empty memberId and changes no role", async () => {
    const response = await updateRole(world.owner, {
      memberId: "",
      role: "office-admin",
    });

    expect([400, 403]).toContain(response.status);
    expect(await storedRole(world.target.memberId)).toBe("member");
    expect(roleChangedEvents()).toEqual([]);
  });
});
