import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { serializeSignedCookie } from "better-call";

const { requestState, intlState, ROLES_OF_F } = vi.hoisted(() => ({
  requestState: { headers: new Headers() },
  intlState: {
    locale: "en" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
  ROLES_OF_F: {
    organizationRoles: {
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowy" },
        permissions: [],
      },
      "office-admin": {
        base: "admin",
        label: { en: "Office admin", pl: "Administrator biura" },
        permissions: [],
      },
      "files-admin": {
        base: "admin",
        label: { en: "Files admin", pl: "Administrator plików" },
        permissions: [],
      },
      "trusted-admin": {
        base: "admin",
        label: { en: "Trusted admin", pl: "Zaufany administrator" },
        permissions: [],
        ownerOnly: true,
      },
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: { ...ROLES_OF_F, security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { acceptInvitationCommand } from "../commands/accept-invitation-command";
import { joinUndeclaredInvitationRoleAsMember } from "@/shared/lib/auth/invitation-role";

const ONE_HOUR_MS = 60 * 60 * 1000;

interface RecordedEvent {
  name: string;
  organizationId: string;
  payload: Record<string, unknown>;
  rejected: string | null;
}

const recordedEvents: RecordedEvent[] = [];

let world: {
  inviterA: { id: string };
  inviterB: { id: string };
  orgA: { id: string };
  orgB: { id: string };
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

function invite(input: {
  organizationId: string;
  inviterId: string;
  email: string;
  role: string;
}): Promise<{ id: string }> {
  return prisma.invitation.create({
    data: {
      organizationId: input.organizationId,
      inviterId: input.inviterId,
      email: input.email,
      role: input.role,
      status: "pending",
      expiresAt: new Date(Date.now() + ONE_HOUR_MS),
    },
    select: { id: true },
  });
}

async function signUpWithInvitation(
  email: string,
  invitationId: string,
): Promise<string> {
  await auth.api.signUpEmail({
    body: {
      name: "Invitee",
      email,
      password: "password-123456",
      invitationId: createInvitationLinkValue({ id: invitationId, email }),
    } as { name: string; email: string; password: string },
  });
  const user = await prisma.user.findUniqueOrThrow({
    where: { email },
    select: { id: true },
  });
  return user.id;
}

function membershipsOf(userId: string) {
  return prisma.member.findMany({
    where: { userId },
    select: { organizationId: true, role: true },
  });
}

function memberAddedEvents(): RecordedEvent[] {
  return recordedEvents.filter(
    (event) => event.name === "organizations.member-added",
  );
}

beforeEach(async () => {
  await resetDatabase();
  intlState.locale = "en";
  recordedEvents.length = 0;
  installDevtoolsSink(
    {
      record: (kind, data) => {
        if (kind === "event") {
          recordedEvents.push(data as RecordedEvent);
        }
      },
    },
    vi.fn(),
  );
  const inviterA = await createUser({ email: "owner@a.example" });
  const inviterB = await createUser({ email: "owner@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: inviterA.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: inviterB.id, role: "owner" }],
  });
  world = { inviterA, inviterB, orgA, orgB };
});

afterEach(() => {
  removeDevtoolsSink();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("sign-up with an invitation that carries a custom organization role", () => {
  it("creates the member row with the declared custom role accountant", async () => {
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "new@example.com",
      role: "accountant",
    });

    const userId = await signUpWithInvitation("new@example.com", invitation.id);

    expect(await membershipsOf(userId)).toEqual([
      { organizationId: world.orgA.id, role: "accountant" },
    ]);
  });

  it("emits organizations.member-added with the role accountant in the invitation's organization", async () => {
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "new@example.com",
      role: "accountant",
    });

    const userId = await signUpWithInvitation("new@example.com", invitation.id);

    expect(memberAddedEvents()).toEqual([
      expect.objectContaining({
        organizationId: world.orgA.id,
        rejected: null,
        payload: expect.objectContaining({ userId, role: "accountant" }),
      }),
    ]);
  });

  it("joins as member when the invitation role gone is not declared", async () => {
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "new@example.com",
      role: "gone",
    });

    const userId = await signUpWithInvitation("new@example.com", invitation.id);

    expect(await membershipsOf(userId)).toEqual([
      { organizationId: world.orgA.id, role: "member" },
    ]);
    expect(memberAddedEvents()).toEqual([
      expect.objectContaining({
        organizationId: world.orgA.id,
        rejected: null,
        payload: expect.objectContaining({ userId, role: "member" }),
      }),
    ]);
  });

  it("creates no member row in another organization and records no event there", async () => {
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "new@example.com",
      role: "accountant",
    });

    await signUpWithInvitation("new@example.com", invitation.id);

    expect(
      await prisma.member.findMany({
        where: { organizationId: world.orgB.id },
        select: { userId: true, role: true },
      }),
    ).toEqual([{ userId: world.inviterB.id, role: "owner" }]);
    expect(
      recordedEvents.filter((event) => event.organizationId === world.orgB.id),
    ).toEqual([]);
  });
});

describe("an existing user accepting an invitation with a custom organization role", () => {
  async function inviteeSignedIn(): Promise<string> {
    const invitee = await createUser({ email: "invitee@example.com" });
    const session = await createSession({
      userId: invitee.id,
      activeOrganizationId: null,
    });
    requestState.headers = await headersFor(session.id);
    return invitee.id;
  }

  it("creates the member row with the declared custom role office-admin", async () => {
    const inviteeId = await inviteeSignedIn();
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "office-admin",
    });

    const result = await acceptInvitationCommand({
      invitationId: invitation.id,
    });

    expect(result).toEqual({
      success: true,
      data: { organizationId: world.orgA.id },
    });
    expect(await membershipsOf(inviteeId)).toEqual([
      { organizationId: world.orgA.id, role: "office-admin" },
    ]);
  });

  it("emits organizations.member-added with the role office-admin, accepted by the bus", async () => {
    const inviteeId = await inviteeSignedIn();
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "office-admin",
    });

    await acceptInvitationCommand({ invitationId: invitation.id });

    expect(memberAddedEvents()).toEqual([
      expect.objectContaining({
        organizationId: world.orgA.id,
        rejected: null,
        payload: expect.objectContaining({
          userId: inviteeId,
          role: "office-admin",
        }),
      }),
    ]);
  });

  it("joins as member when the invitation role gone is not declared", async () => {
    const inviteeId = await inviteeSignedIn();
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "gone",
    });

    const result = await acceptInvitationCommand({
      invitationId: invitation.id,
    });

    expect(result).toEqual({
      success: true,
      data: { organizationId: world.orgA.id },
    });
    expect(await membershipsOf(inviteeId)).toEqual([
      { organizationId: world.orgA.id, role: "member" },
    ]);
  });

  it("emits organizations.member-added with the role member, accepted by the bus, for the undeclared invitation role gone", async () => {
    const inviteeId = await inviteeSignedIn();
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "gone",
    });

    await acceptInvitationCommand({ invitationId: invitation.id });

    expect(memberAddedEvents()).toEqual([
      expect.objectContaining({
        organizationId: world.orgA.id,
        rejected: null,
        payload: expect.objectContaining({
          userId: inviteeId,
          role: "member",
        }),
      }),
    ]);
  });

  it("the better-auth accept endpoint also joins as member for the undeclared invitation role gone", async () => {
    const inviteeId = await inviteeSignedIn();
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "gone",
    });

    await auth.api.acceptInvitation({
      headers: requestState.headers,
      body: { invitationId: invitation.id },
    });

    expect(await membershipsOf(inviteeId)).toEqual([
      { organizationId: world.orgA.id, role: "member" },
    ]);
    expect(
      memberAddedEvents().map((event) => [event.rejected, event.payload.role]),
    ).toEqual([[null, "member"]]);
  });

  it("the better-auth accept endpoint keeps the declared owner-only custom role trusted-admin", async () => {
    const inviteeId = await inviteeSignedIn();
    const invitation = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "trusted-admin",
    });

    await auth.api.acceptInvitation({
      headers: requestState.headers,
      body: { invitationId: invitation.id },
    });

    expect(await membershipsOf(inviteeId)).toEqual([
      { organizationId: world.orgA.id, role: "trusted-admin" },
    ]);
  });

  it("accepting organization A's invitation leaves organization B's members and its pending invitation untouched", async () => {
    const inviteeId = await inviteeSignedIn();
    const invitationA = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "office-admin",
    });
    const invitationB = await invite({
      organizationId: world.orgB.id,
      inviterId: world.inviterB.id,
      email: "invitee@example.com",
      role: "accountant",
    });

    await acceptInvitationCommand({ invitationId: invitationA.id });

    expect(await membershipsOf(inviteeId)).toEqual([
      { organizationId: world.orgA.id, role: "office-admin" },
    ]);
    expect(
      await prisma.member.count({ where: { organizationId: world.orgB.id } }),
    ).toBe(1);
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: invitationB.id },
        select: { status: true },
      }),
    ).toEqual({ status: "pending" });
    expect(memberAddedEvents().map((event) => event.organizationId)).toEqual([
      world.orgA.id,
    ]);
  });
});

describe("the accept hook rewrites only the invitation being accepted", () => {
  function storedRole(invitationId: string) {
    return prisma.invitation.findUniqueOrThrow({
      where: { id: invitationId },
      select: { role: true },
    });
  }

  it("accepting organization A's gone invitation leaves other pending invitations in A and B with their roles", async () => {
    const invitee = await createUser({ email: "invitee@example.com" });
    const session = await createSession({
      userId: invitee.id,
      activeOrganizationId: null,
    });
    requestState.headers = await headersFor(session.id);
    const accepted = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "gone",
    });
    const otherInA = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "colleague@example.com",
      role: "admin",
    });
    const otherInB = await invite({
      organizationId: world.orgB.id,
      inviterId: world.inviterB.id,
      email: "invitee@example.com",
      role: "accountant",
    });

    await acceptInvitationCommand({ invitationId: accepted.id });

    expect(await storedRole(otherInA.id)).toEqual({ role: "admin" });
    expect(await storedRole(otherInB.id)).toEqual({ role: "accountant" });
    expect(await membershipsOf(invitee.id)).toEqual([
      { organizationId: world.orgA.id, role: "member" },
    ]);
  });

  it("leaves an invitation untouched when the given organization is not the invitation's own", async () => {
    const invitationA = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "gone",
    });

    await joinUndeclaredInvitationRoleAsMember({
      invitation: {
        id: invitationA.id,
        organizationId: world.orgB.id,
        role: "gone",
      },
    });

    expect(await storedRole(invitationA.id)).toEqual({ role: "gone" });
  });

  it("leaves an invitation that is no longer pending untouched", async () => {
    const acceptedInvitation = await prisma.invitation.create({
      data: {
        organizationId: world.orgA.id,
        inviterId: world.inviterA.id,
        email: "invitee@example.com",
        role: "gone",
        status: "accepted",
        expiresAt: new Date(Date.now() + ONE_HOUR_MS),
      },
      select: { id: true },
    });

    await joinUndeclaredInvitationRoleAsMember({
      invitation: {
        id: acceptedInvitation.id,
        organizationId: world.orgA.id,
        role: "gone",
      },
    });

    expect(await storedRole(acceptedInvitation.id)).toEqual({ role: "gone" });
  });

  it("rewrites a pending undeclared invitation role in its own organization to member", async () => {
    const invitationA = await invite({
      organizationId: world.orgA.id,
      inviterId: world.inviterA.id,
      email: "invitee@example.com",
      role: "gone",
    });

    await joinUndeclaredInvitationRoleAsMember({
      invitation: {
        id: invitationA.id,
        organizationId: world.orgA.id,
        role: "gone",
      },
    });

    expect(await storedRole(invitationA.id)).toEqual({ role: "member" });
  });
});
