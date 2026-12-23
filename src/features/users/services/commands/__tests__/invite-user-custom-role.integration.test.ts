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

const { currentHeaders } = vi.hoisted(() => ({
  currentHeaders: { value: new Headers() },
}));

vi.mock("@/gato.config", async () => ({
  default: {
    ...(await import("@/features/users/__tests__/organization-role-fixture"))
      .ROLES_OF_F,
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => currentHeaders.value),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/users/__tests__/english-translations"))
      .englishIntlServer,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { inviteUserCommand } from "../invite-user-command";

interface RecordedEvent {
  name: string;
  organizationId: string;
  payload: Record<string, unknown>;
  rejected: string | null;
}

const recordedEvents: RecordedEvent[] = [];

const NOT_ASSIGNABLE = {
  success: false,
  code: "users.role-not-assignable",
  error: "This role cannot be assigned here",
};

let world: { admin: { id: string }; orgA: { id: string } };

async function signInAs(
  userId: string,
  activeOrganizationId: string,
): Promise<void> {
  const session = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  currentHeaders.value = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function invitationRoles(): Promise<string[]> {
  const rows = await prisma.invitation.findMany({
    where: { email: "new@a.example" },
    select: { role: true },
  });
  return rows.map((row) => row.role);
}

async function membershipOfInvitee(): Promise<
  { organizationId: string; role: string }[]
> {
  return prisma.member.findMany({
    where: { user: { email: "new@a.example" } },
    select: { organizationId: true, role: true },
  });
}

beforeEach(async () => {
  currentHeaders.value = new Headers();
  await resetDatabase();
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
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  world = { admin, orgA };
  await signInAs(admin.id, orgA.id);
});

afterEach(() => {
  removeDevtoolsSink();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("users.invite with a custom organization role under F", () => {
  it("invites as accountant: invitation row, member row after registration and users.invited carry accountant", async () => {
    const result = await inviteUserCommand({
      name: "New User",
      email: "new@a.example",
      role: "accountant",
    });

    expect(result.success).toBe(true);
    expect(await invitationRoles()).toEqual(["accountant"]);
    expect(await membershipOfInvitee()).toEqual([
      { organizationId: world.orgA.id, role: "accountant" },
    ]);
    expect(
      recordedEvents.filter((event) => event.name === "users.invited"),
    ).toEqual([
      expect.objectContaining({
        organizationId: world.orgA.id,
        rejected: null,
        payload: expect.objectContaining({
          email: "new@a.example",
          role: "accountant",
        }),
      }),
    ]);
  });

  it.each(["owner", "boss"])(
    "refuses %s as not assignable with no invitation and no user",
    async (role) => {
      const result = await inviteUserCommand({
        name: "New User",
        email: "new@a.example",
        role,
      });

      expect(result).toEqual(NOT_ASSIGNABLE);
      expect(await prisma.invitation.count()).toBe(0);
      expect(
        await prisma.user.findUnique({ where: { email: "new@a.example" } }),
      ).toBeNull();
      expect(
        recordedEvents.filter((event) => event.name === "users.invited"),
      ).toEqual([]);
    },
  );

  it("without a role the invitee joins as member", async () => {
    const result = await inviteUserCommand({
      name: "New User",
      email: "new@a.example",
    });

    expect(result.success).toBe(true);
    expect(await invitationRoles()).toEqual(["member"]);
    expect(await membershipOfInvitee()).toEqual([
      { organizationId: world.orgA.id, role: "member" },
    ]);
  });
});
