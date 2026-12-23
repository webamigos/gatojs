import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | { user: { id: string; role: string } },
  },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => currentSession.value } },
}));

import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { admitSignup } from "@/shared/lib/auth/signup-decision";
import { prisma } from "@/shared/lib/prisma";
import {
  TenantScopeError,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import { joinOrganizationCommand } from "../commands/member-commands";
import { getDefaultActiveOrganizationId } from "../queries/default-organization-query";
import { getSwitchableOrganizationsQuery } from "../queries/switchable-organizations-query";
import { resolveSignupMembership } from "../signup-membership";

const FAR_FUTURE = new Date("2999-01-01T00:00:00.000Z");

type Ids = { id: string };

let world: {
  both: Ids;
  onlyB: Ids;
  nobody: Ids;
  superadmin: Ids;
  zeta: Ids;
  alfa: Ids;
  oldest: Ids;
};
let logs: LogCapture;

function inAlfa<T>(fn: () => Promise<T>): Promise<T> {
  return runInRequestOrganization({ organizationId: world.alfa.id }, fn);
}

function invite(organization: Ids): Promise<Ids> {
  return createInvitation({
    organizationId: organization.id,
    inviterId: world.both.id,
    email: "new@example.com",
    role: "admin",
    expiresAt: FAR_FUTURE,
  });
}

async function statusOf({ id }: Ids): Promise<string> {
  const { status } = await prisma.invitation.findUniqueOrThrow({
    where: { id },
    select: { status: true },
  });
  return status;
}

function membershipsOf({ id }: Ids) {
  return prisma.member.findMany({
    where: { userId: id },
    select: { organizationId: true, role: true },
  });
}

function errorMessages(): string[] {
  return logs.records
    .filter(({ level }) => level === "error")
    .map(({ message }) => message);
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  const both = await createUser({ email: "both@example.com" });
  const onlyB = await createUser({ email: "only-b@example.com" });
  const nobody = await createUser({ email: "nobody@example.com" });
  const superadmin = await createUser({
    email: "service@gatojs.example",
    role: "superadmin",
  });
  const zeta = await createOrganization({
    name: "Zeta",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: both.id, role: "member" },
      { userId: onlyB.id, role: "member" },
    ],
  });
  const alfa = await createOrganization({
    name: "Alfa",
    createdAt: new Date("2026-03-01T00:00:00.000Z"),
    members: [{ userId: both.id, role: "owner" }],
  });
  const oldest = await createOrganization({
    name: "Middle",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  world = { both, onlyB, nobody, superadmin, zeta, alfa, oldest };
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("getDefaultActiveOrganizationId inside the request scope of another organization", () => {
  it("returns the organization of a user who is only a member there, without an error in the log", async () => {
    const found = await inAlfa(() =>
      getDefaultActiveOrganizationId(world.onlyB.id),
    );

    expect(found).toBe(world.zeta.id);
    expect(errorMessages()).toEqual([]);
  });

  it("returns the oldest organization for a superadmin without memberships", async () => {
    const found = await inAlfa(() =>
      getDefaultActiveOrganizationId(world.superadmin.id),
    );

    expect(found).toBe(world.oldest.id);
    expect(errorMessages()).toEqual([]);
  });

  it("returns null for a user without memberships, without an error in the log", async () => {
    const found = await inAlfa(() =>
      getDefaultActiveOrganizationId(world.nobody.id),
    );

    expect(found).toBeNull();
    expect(errorMessages()).toEqual([]);
  });
});

describe("getSwitchableOrganizationsQuery inside the request scope of one organization", () => {
  it("lists every organization of a member, sorted by name", async () => {
    currentSession.value = { user: { id: world.both.id, role: "user" } };

    await expect(inAlfa(getSwitchableOrganizationsQuery)).resolves.toEqual([
      { id: world.alfa.id, name: "Alfa", isMember: true },
      { id: world.zeta.id, name: "Zeta", isMember: true },
    ]);
  });

  it("lists every organization for a superadmin and marks where there is a membership", async () => {
    await prisma.member.create({
      data: {
        organizationId: world.zeta.id,
        userId: world.superadmin.id,
        role: "member",
      },
    });
    currentSession.value = {
      user: { id: world.superadmin.id, role: "superadmin" },
    };

    await expect(inAlfa(getSwitchableOrganizationsQuery)).resolves.toEqual([
      { id: world.alfa.id, name: "Alfa", isMember: false },
      { id: world.oldest.id, name: "Middle", isMember: false },
      { id: world.zeta.id, name: "Zeta", isMember: true },
    ]);
  });
});

describe("joinOrganizationCommand with an invitation", () => {
  function join(organization: Ids, invitation: Ids) {
    return joinOrganizationCommand({
      userId: world.nobody.id,
      organizationId: organization.id,
      role: "member",
      invitationId: invitation.id,
    });
  }

  it("of the same organization joins and accepts it inside the request scope", async () => {
    const invitation = await invite(world.alfa);

    await inAlfa(() => join(world.alfa, invitation));

    expect(await membershipsOf(world.nobody)).toEqual([
      { organizationId: world.alfa.id, role: "member" },
    ]);
    expect(await statusOf(invitation)).toBe("accepted");
  });

  it.each([
    ["inside the request scope", inAlfa],
    ["outside a request scope", <T>(fn: () => Promise<T>) => fn()],
  ])(
    "of another organization %s rejects, joins nothing and leaves it pending",
    async (_name, run) => {
      const foreign = await invite(world.zeta);

      const attempt = run(() => join(world.alfa, foreign));

      await expect(attempt).rejects.toMatchObject({ code: "P2025" });
      await expect(attempt).rejects.not.toBeInstanceOf(TenantScopeError);
      expect(await membershipsOf(world.nobody)).toEqual([]);
      expect(await statusOf(foreign)).toBe("pending");
    },
  );

  it.each(["canceled", "accepted"] as const)(
    "that is already %s rejects and keeps its status",
    async (status) => {
      const invitation = await invite(world.alfa);
      await prisma.invitation.update({
        where: { id: invitation.id },
        data: { status },
      });

      await expect(join(world.alfa, invitation)).rejects.toMatchObject({
        code: "P2025",
      });
      expect(await membershipsOf(world.nobody)).toEqual([]);
      expect(await statusOf(invitation)).toBe(status);
    },
  );
});

describe("a sign-up decision inside the request scope of another organization", () => {
  it("finds the pending invitation of the email and admits it", async () => {
    const invitation = await invite(world.zeta);

    await expect(
      inAlfa(() =>
        admitSignup({
          path: "/sign-up/email",
          user: { email: "new@example.com", emailVerified: false },
          body: {
            invitationId: createInvitationLinkValue({
              id: invitation.id,
              email: "new@example.com",
            }),
          },
          oauthServerContext: null,
          publicSignup: false,
        }),
      ),
    ).resolves.toEqual({ kind: "admitted", invitationId: invitation.id });
  });

  it("resolves the membership from the invitation", async () => {
    const invitation = await invite(world.zeta);

    await expect(
      inAlfa(() =>
        resolveSignupMembership({
          multiOrg: false,
          invitationId: invitation.id,
          userName: "New",
          email: "new@example.com",
        }),
      ),
    ).resolves.toEqual({
      action: "join",
      organizationId: world.zeta.id,
      role: "admin",
      invitationId: invitation.id,
    });
  });

  it("still refuses an invitation of another email", async () => {
    const invitation = await invite(world.zeta);

    await expect(
      inAlfa(() =>
        resolveSignupMembership({
          multiOrg: false,
          invitationId: invitation.id,
          userName: "Other",
          email: "other@example.com",
        }),
      ),
    ).rejects.toMatchObject({ body: { code: "INVITATION_INVALID" } });
  });
});
