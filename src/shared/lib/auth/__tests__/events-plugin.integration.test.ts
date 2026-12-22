import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";
import type { DomainEvent } from "@/shared/lib/events";

const { received, envOverrides, probeFailures } = vi.hoisted(() => ({
  received: [] as DomainEvent[],
  envOverrides: {} as Record<string, unknown>,
  probeFailures: { deleted: false },
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const record = (event: DomainEvent) => {
    received.push(event);
  };
  const recordDeleted = (event: DomainEvent) => {
    if (probeFailures.deleted) {
      throw new Error("probe subscriber failed");
    }
    received.push(event);
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
    env: new Proxy(
      {},
      {
        get: (_target, key) =>
          typeof key === "string" && key in envOverrides
            ? envOverrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
    authPlugins: [],
    auditSinks: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "organizations.created": { id: "probe.created", run: record },
          "organizations.member-added": {
            id: "probe.member-added",
            run: record,
          },
          "organizations.member-removed": {
            id: "probe.member-removed",
            run: record,
          },
          "organizations.member-role-changed": {
            id: "probe.member-role-changed",
            run: record,
          },
          "users.invited": { id: "probe.invited", run: record },
          "users.invitation-accepted": {
            id: "probe.invitation-accepted",
            run: record,
          },
          "users.invitation-canceled": {
            id: "probe.invitation-canceled",
            run: record,
          },
          "auth.signed-up": { id: "probe.signed-up", run: record },
          "organizations.deleted": {
            id: "probe.deleted",
            run: recordDeleted,
          },
        },
      },
    ],
  };
});
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { testId } from "@/test/ids";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const IN_AN_HOUR = () => new Date(Date.now() + 60 * 60 * 1000);

let world: {
  alice: { id: string };
  bob: { id: string };
  orgA: { id: string };
  orgB: { id: string };
  headersA: Headers;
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
  role: "admin" | "member",
): Promise<{ userId: string; memberId: string }> {
  const user = await createUser({ email });
  const member = await prisma.member.create({
    data: { organizationId, userId: user.id, role },
    select: { id: true },
  });
  return { userId: user.id, memberId: member.id };
}

async function postToAuth(
  path: string,
  headers: Headers,
  body: unknown,
): Promise<Response> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", "http://localhost:3000");
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  );
}

async function storedRole(memberId: string): Promise<string> {
  const member = await prisma.member.findUniqueOrThrow({
    where: { id: memberId },
    select: { role: true },
  });
  return member.role;
}

const MULTI_VALUED_ROLES: Array<[string, string | string[]]> = [
  ["the list admin+member", ["admin", "member"]],
  ["the comma string member,member", "member,member"],
  ["the comma string admin,member", "admin,member"],
];

function inOrganization(organizationId: string): DomainEvent[] {
  return received.filter((event) => event.organizationId === organizationId);
}

beforeEach(async () => {
  received.length = 0;
  probeFailures.deleted = false;
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example", role: "admin" });
  const bob = await createUser({ email: "bob@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  const session = await createSession({
    userId: alice.id,
    activeOrganizationId: orgA.id,
  });
  world = { alice, bob, orgA, orgB, headersA: await headersFor(session.id) };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("core auth events plugin on real better-auth, without audit-logs", () => {
  it("/organization/invite-member emits users.invited in organization A with the inviter as actor", async () => {
    const invitation = await auth.api.createInvitation({
      headers: world.headersA,
      body: { email: "nowy@a.example", role: "member" },
    });

    expect(invitation.email).toBe("nowy@a.example");
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.alice.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          invitationId: invitation.id,
          email: "nowy@a.example",
          role: "member",
        },
      },
    ]);
    expect(inOrganization(world.orgB.id)).toEqual([]);
  });

  it("/organization/cancel-invitation emits users.invitation-canceled in the invitation's organization", async () => {
    const invitation = await createInvitation({
      organizationId: world.orgA.id,
      inviterId: world.alice.id,
      email: "nowy@a.example",
      expiresAt: IN_AN_HOUR(),
    });

    await auth.api.cancelInvitation({
      headers: world.headersA,
      body: { invitationId: invitation.id },
    });

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invitation-canceled",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.alice.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: invitation.id },
      },
    ]);
    expect(inOrganization(world.orgB.id)).toEqual([]);
  });

  it("/organization/accept-invitation emits users.invitation-accepted then organizations.member-added with the accepting user as actor", async () => {
    const dave = await createUser({ email: "dave@a.example" });
    const invitation = await createInvitation({
      organizationId: world.orgA.id,
      inviterId: world.alice.id,
      email: "dave@a.example",
      role: "admin",
      expiresAt: IN_AN_HOUR(),
    });
    const daveSession = await createSession({
      userId: dave.id,
      activeOrganizationId: null,
    });

    await auth.api.acceptInvitation({
      headers: await headersFor(daveSession.id),
      body: { invitationId: invitation.id },
    });

    const member = await prisma.member.findFirstOrThrow({
      where: { organizationId: world.orgA.id, userId: dave.id },
      select: { id: true },
    });
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invitation-accepted",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: dave.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: invitation.id, userId: dave.id },
      },
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-added",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: dave.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { memberId: member.id, userId: dave.id, role: "admin" },
      },
    ]);
    expect(inOrganization(world.orgB.id)).toEqual([]);
  });

  it("/organization/update-member-role from member to admin emits previousRole member and role admin", async () => {
    const carol = await addMember(world.orgA.id, "carol@a.example", "member");

    await auth.api.updateMemberRole({
      headers: world.headersA,
      body: { memberId: carol.memberId, role: "admin" },
    });

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-role-changed",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.alice.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: carol.memberId,
          userId: carol.userId,
          previousRole: "member",
          role: "admin",
        },
      },
    ]);
    expect(inOrganization(world.orgB.id)).toEqual([]);
  });

  it("/organization/update-member-role from admin to member emits previousRole admin and role member", async () => {
    const carol = await addMember(world.orgA.id, "carol@a.example", "admin");

    await auth.api.updateMemberRole({
      headers: world.headersA,
      body: { memberId: carol.memberId, role: "member" },
    });

    expect(received.map((event) => event.payload)).toEqual([
      {
        memberId: carol.memberId,
        userId: carol.userId,
        previousRole: "admin",
        role: "member",
      },
    ]);
  });

  it("/organization/remove-member emits organizations.member-removed with the removed member's role", async () => {
    const carol = await addMember(world.orgA.id, "carol@a.example", "member");

    await auth.api.removeMember({
      headers: world.headersA,
      body: { memberIdOrEmail: carol.memberId },
    });

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-removed",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.alice.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: carol.memberId,
          userId: carol.userId,
          role: "member",
        },
      },
    ]);
    expect(inOrganization(world.orgB.id)).toEqual([]);
  });

  it("an invitation with an invalid role is rejected and emits nothing", async () => {
    await expect(
      auth.api.createInvitation({
        headers: world.headersA,
        body: { email: "nowy@a.example", role: "nieistniejaca" as "member" },
      }),
    ).rejects.toThrow();

    expect(received).toEqual([]);
  });

  it("an invitation into organization B by a member of A only is rejected and emits nothing", async () => {
    await expect(
      auth.api.createInvitation({
        headers: world.headersA,
        body: {
          email: "nowy@b.example",
          role: "member",
          organizationId: world.orgB.id,
        },
      }),
    ).rejects.toThrow();

    expect(received).toEqual([]);
    expect(await prisma.invitation.count()).toBe(0);
  });

  it("updating the role of an unknown member is rejected and emits nothing", async () => {
    await expect(
      auth.api.updateMemberRole({
        headers: world.headersA,
        body: { memberId: testId("member-that-does-not-exist"), role: "admin" },
      }),
    ).rejects.toThrow();

    expect(received).toEqual([]);
  });

  it("removing an unknown member is rejected and emits nothing", async () => {
    await expect(
      auth.api.removeMember({
        headers: world.headersA,
        body: { memberIdOrEmail: testId("member-that-does-not-exist") },
      }),
    ).rejects.toThrow();

    expect(received).toEqual([]);
  });

  it("removing a member of organization B from organization A is rejected, emits nothing and keeps the member", async () => {
    const intruded = await addMember(
      world.orgB.id,
      "carol@b.example",
      "member",
    );

    await expect(
      auth.api.removeMember({
        headers: world.headersA,
        body: { memberIdOrEmail: intruded.memberId },
      }),
    ).rejects.toThrow();

    expect(received).toEqual([]);
    expect(
      await prisma.member.count({ where: { id: intruded.memberId } }),
    ).toBe(1);
  });

  it("other organization endpoints emit nothing", async () => {
    await auth.api.listOrganizations({ headers: world.headersA });
    await auth.api.getFullOrganization({ headers: world.headersA });
    await auth.api.listInvitations({ headers: world.headersA });

    expect(received).toEqual([]);
  });

  it("/organization/create with MULTI_ORG=true emits one organizations.created for the new organization", async () => {
    envOverrides.MULTI_ORG = true;

    const created = await auth.api.createOrganization({
      headers: world.headersA,
      body: { name: "Org C", slug: "org-c" },
    });

    const stored = await prisma.organization.findUniqueOrThrow({
      where: { slug: "org-c" },
      select: { id: true },
    });
    expect(created?.id).toBe(stored.id);
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.created",
        scope: "organization",
        organizationId: stored.id,
        actorUserId: world.alice.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { name: "Org C", slug: "org-c", ownerUserId: world.alice.id },
      },
    ]);
    expect(inOrganization(world.orgA.id)).toEqual([]);
    expect(inOrganization(world.orgB.id)).toEqual([]);
  });

  it("/organization/create with MULTI_ORG=false is rejected and emits nothing", async () => {
    envOverrides.MULTI_ORG = false;

    await expect(
      auth.api.createOrganization({
        headers: world.headersA,
        body: { name: "Org C", slug: "org-c" },
      }),
    ).rejects.toThrow();

    expect(received).toEqual([]);
    expect(await prisma.organization.count({ where: { slug: "org-c" } })).toBe(
      0,
    );
  });
});

describe("organization role guard on real better-auth", () => {
  it.each(MULTI_VALUED_ROLES)(
    "an invitation with %s is rejected with 400, stores no invitation and emits nothing",
    async (_label, role) => {
      await expect(
        auth.api.createInvitation({
          headers: world.headersA,
          body: { email: "nowy@a.example", role: role as "member" },
        }),
      ).rejects.toMatchObject({ statusCode: 400 });

      expect(await prisma.invitation.count()).toBe(0);
      expect(received).toEqual([]);
    },
  );

  it.each(MULTI_VALUED_ROLES)(
    "a role change to %s is rejected with 400, keeps the stored role member and emits nothing",
    async (_label, role) => {
      const carol = await addMember(world.orgA.id, "carol@a.example", "member");

      await expect(
        auth.api.updateMemberRole({
          headers: world.headersA,
          body: { memberId: carol.memberId, role: role as "admin" },
        }),
      ).rejects.toMatchObject({ statusCode: 400 });

      expect(await storedRole(carol.memberId)).toBe("member");
      expect(received).toEqual([]);
    },
  );

  it("an HTTP invitation with the role admin,member gets status 400 and stores nothing", async () => {
    const response = await postToAuth(
      "/organization/invite-member",
      world.headersA,
      { email: "nowy@a.example", role: "admin,member" },
    );

    expect(response.status).toBe(400);
    expect(await prisma.invitation.count()).toBe(0);
    expect(received).toEqual([]);
  });

  it("an HTTP role change to the list admin+member gets status 400 and keeps the stored role", async () => {
    const carol = await addMember(world.orgA.id, "carol@a.example", "member");

    const response = await postToAuth(
      "/organization/update-member-role",
      world.headersA,
      { memberId: carol.memberId, role: ["admin", "member"] },
    );

    expect(response.status).toBe(400);
    expect(await storedRole(carol.memberId)).toBe("member");
    expect(received).toEqual([]);
  });

  it("an HTTP invitation with the role admin still succeeds", async () => {
    const response = await postToAuth(
      "/organization/invite-member",
      world.headersA,
      { email: "nowy@a.example", role: "admin" },
    );

    expect(response.status).toBe(200);
    expect(await prisma.invitation.count()).toBe(1);
  });

  it("an invitation with the role admin still succeeds and emits users.invited with role admin", async () => {
    const invitation = await auth.api.createInvitation({
      headers: world.headersA,
      body: { email: "nowy@a.example", role: "admin" },
    });

    const stored = await prisma.invitation.findUniqueOrThrow({
      where: { id: invitation.id },
      select: { role: true },
    });
    expect(stored.role).toBe("admin");
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.alice.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          invitationId: invitation.id,
          email: "nowy@a.example",
          role: "admin",
        },
      },
    ]);
  });

  it("a role change to admin still succeeds and stores admin", async () => {
    const carol = await addMember(world.orgA.id, "carol@a.example", "member");

    await auth.api.updateMemberRole({
      headers: world.headersA,
      body: { memberId: carol.memberId, role: "admin" },
    });

    expect(await storedRole(carol.memberId)).toBe("admin");
    expect(received.map((event) => event.name)).toEqual([
      "organizations.member-role-changed",
    ]);
  });
});

describe("leaving and deleting an organization on real better-auth", () => {
  it("a member of A and B who leaves B with A active emits one organizations.member-removed in B and keeps the membership in A", async () => {
    const erinInA = await addMember(world.orgA.id, "erin@a.example", "member");
    const erinInB = await prisma.member.create({
      data: {
        organizationId: world.orgB.id,
        userId: erinInA.userId,
        role: "member",
      },
      select: { id: true },
    });
    const erinSession = await createSession({
      userId: erinInA.userId,
      activeOrganizationId: world.orgA.id,
    });

    await auth.api.leaveOrganization({
      headers: await headersFor(erinSession.id),
      body: { organizationId: world.orgB.id },
    });

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-removed",
        scope: "organization",
        organizationId: world.orgB.id,
        actorUserId: erinInA.userId,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: erinInB.id,
          userId: erinInA.userId,
          role: "member",
        },
      },
    ]);
    expect(inOrganization(world.orgA.id)).toEqual([]);
    expect(await prisma.member.count({ where: { id: erinInA.memberId } })).toBe(
      1,
    );
    expect(await prisma.member.count({ where: { id: erinInB.id } })).toBe(0);
  });

  it("an admin who leaves the active organization emits organizations.member-removed with role admin", async () => {
    const frank = await addMember(world.orgA.id, "frank@a.example", "admin");
    const frankSession = await createSession({
      userId: frank.userId,
      activeOrganizationId: world.orgA.id,
    });

    await auth.api.leaveOrganization({
      headers: await headersFor(frankSession.id),
      body: { organizationId: world.orgA.id },
    });

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-removed",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: frank.userId,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: frank.memberId,
          userId: frank.userId,
          role: "admin",
        },
      },
    ]);
    expect(inOrganization(world.orgB.id)).toEqual([]);
  });

  it("the only owner leaving is rejected, emits nothing and keeps the membership", async () => {
    const bobSession = await createSession({
      userId: world.bob.id,
      activeOrganizationId: world.orgB.id,
    });

    await expect(
      auth.api.leaveOrganization({
        headers: await headersFor(bobSession.id),
        body: { organizationId: world.orgB.id },
      }),
    ).rejects.toThrow();

    expect(received).toEqual([]);
    expect(
      await prisma.member.count({
        where: { organizationId: world.orgB.id, userId: world.bob.id },
      }),
    ).toBe(1);
  });

  it("leaving an organization the user is not a member of is rejected and emits nothing", async () => {
    await expect(
      auth.api.leaveOrganization({
        headers: world.headersA,
        body: { organizationId: world.orgB.id },
      }),
    ).rejects.toThrow();

    expect(received).toEqual([]);
  });
});

describe("deleting an organization on real better-auth", () => {
  async function organizationExists(organizationId: string): Promise<boolean> {
    return (
      (await prisma.organization.count({ where: { id: organizationId } })) === 1
    );
  }

  it.each([true, false])(
    "the owner deleting the active organization A with MULTI_ORG=%s gets 200 and emits exactly one organizations.deleted in A with the name read before the delete",
    async (multiOrg) => {
      envOverrides.MULTI_ORG = multiOrg;

      const response = await postToAuth(
        "/organization/delete",
        world.headersA,
        { organizationId: world.orgA.id },
      );

      expect(response.status).toBe(200);
      expect(received).toEqual([
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "organizations.deleted",
          scope: "organization",
          organizationId: world.orgA.id,
          actorUserId: world.alice.id,
          serviceMode: false,
          impersonatedBy: null,
          payload: { name: "Org A" },
        },
      ]);
      expect(await organizationExists(world.orgA.id)).toBe(false);
      expect(await organizationExists(world.orgB.id)).toBe(true);
      expect(inOrganization(world.orgB.id)).toEqual([]);
    },
  );

  it("an owner of A and B deleting B with A active emits organizations.deleted in B, not in the active A", async () => {
    envOverrides.MULTI_ORG = true;
    await prisma.member.create({
      data: {
        organizationId: world.orgB.id,
        userId: world.alice.id,
        role: "owner",
      },
    });

    const response = await postToAuth("/organization/delete", world.headersA, {
      organizationId: world.orgB.id,
    });

    expect(response.status).toBe(200);
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.deleted",
        scope: "organization",
        organizationId: world.orgB.id,
        actorUserId: world.alice.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { name: "Org B" },
      },
    ]);
    expect(inOrganization(world.orgA.id)).toEqual([]);
    expect(await organizationExists(world.orgA.id)).toBe(true);
    expect(await organizationExists(world.orgB.id)).toBe(false);
  });

  it("deleting organization B by a non-member is rejected, emits nothing and keeps B", async () => {
    envOverrides.MULTI_ORG = true;

    const response = await postToAuth("/organization/delete", world.headersA, {
      organizationId: world.orgB.id,
    });

    expect(response.status).not.toBe(200);
    expect(received).toEqual([]);
    expect(await organizationExists(world.orgB.id)).toBe(true);
  });

  it("deleting an unknown organization is rejected and emits nothing", async () => {
    envOverrides.MULTI_ORG = true;

    const response = await postToAuth("/organization/delete", world.headersA, {
      organizationId: testId("organization-that-does-not-exist"),
    });

    expect(response.status).not.toBe(200);
    expect(received).toEqual([]);
    expect(await prisma.organization.count()).toBe(2);
  });

  it("deleting without a session is rejected, emits nothing and keeps A", async () => {
    envOverrides.MULTI_ORG = true;

    const response = await postToAuth("/organization/delete", new Headers(), {
      organizationId: world.orgA.id,
    });

    expect(response.status).not.toBe(200);
    expect(received).toEqual([]);
    expect(await organizationExists(world.orgA.id)).toBe(true);
  });

  it("a userId of another user in the body still gives the session user as the actor", async () => {
    envOverrides.MULTI_ORG = true;

    const response = await postToAuth("/organization/delete", world.headersA, {
      organizationId: world.orgA.id,
      userId: world.bob.id,
    });

    expect(response.status).toBe(200);
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.deleted",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.alice.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { name: "Org A" },
      },
    ]);
  });

  it("a throwing organizations.deleted subscriber leaves the 200 response and the deletion unchanged", async () => {
    envOverrides.MULTI_ORG = true;
    probeFailures.deleted = true;

    const response = await postToAuth("/organization/delete", world.headersA, {
      organizationId: world.orgA.id,
    });

    expect(response.status).toBe(200);
    expect(await organizationExists(world.orgA.id)).toBe(false);
    expect(await organizationExists(world.orgB.id)).toBe(true);
  });

  it("deleting the same organization twice emits only once", async () => {
    envOverrides.MULTI_ORG = true;

    const first = await postToAuth("/organization/delete", world.headersA, {
      organizationId: world.orgA.id,
    });
    const second = await postToAuth("/organization/delete", world.headersA, {
      organizationId: world.orgA.id,
    });

    expect(first.status).toBe(200);
    expect(second.status).not.toBe(200);
    expect(received.map((event) => event.name)).toEqual([
      "organizations.deleted",
    ]);
  });
});
