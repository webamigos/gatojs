import {
  afterAll,
  afterEach,
  beforeAll,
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
import { setOrganizationRoleCommand } from "../set-organization-role-command";

interface RecordedEvent {
  name: string;
  organizationId: string;
  payload: Record<string, unknown>;
  rejected: string | null;
}

const recordedEvents: RecordedEvent[] = [];

const RESULTS = {
  failed: {
    success: false,
    code: "users.set-organization-role-failed",
    error: "Could not change the organization role",
  },
  roleNotAssignable: {
    success: false,
    code: "users.role-not-assignable",
    error: "This role cannot be assigned here",
  },
  notAMember: {
    success: false,
    code: "users.not-a-member",
    error: "This user is not a member of the organization",
  },
  ownerRoleLocked: {
    success: false,
    code: "users.owner-role-locked",
    error: "The owner's role cannot be changed here",
  },
  denied: {
    success: false,
    code: "core.denied",
    error: "You do not have permission",
  },
  serviceMode: {
    success: false,
    code: "core.service-mode-confirmation-required",
    error: "Confirm the change in service mode",
  },
  impersonating: {
    success: false,
    code: "core.impersonation-blocked",
    error:
      "This action is not available while you act as another user. Return to your own account first.",
  },
} as const;

let world: {
  admin: { id: string };
  superadmin: { id: string };
  orgAdmin: { id: string };
  u: { id: string };
  ownerU: { id: string };
  onlyB: { id: string };
  orgA: { id: string };
  orgB: { id: string };
  memberUInA: string;
};

async function signInAs(
  userId: string,
  activeOrganizationId: string,
  impersonatedBy: string | null = null,
): Promise<void> {
  const session = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.update({
    where: { id: session.id },
    data: { impersonatedBy },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  currentHeaders.value = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function rolesOf(userId: string): Promise<Record<string, string>> {
  const rows = await prisma.member.findMany({
    where: { userId },
    select: { organizationId: true, role: true },
  });
  return Object.fromEntries(rows.map((row) => [row.organizationId, row.role]));
}

async function addMember(
  organizationId: string,
  userId: string,
  role: string,
): Promise<string> {
  const row = await prisma.member.create({
    data: { organizationId, userId, role },
    select: { id: true },
  });
  return row.id;
}

function roleChangedEvents(): RecordedEvent[] {
  return recordedEvents.filter(
    (event) => event.name === "organizations.member-role-changed",
  );
}

async function memberUpdateStatements(): Promise<number> {
  const [row] = await prisma.$queryRawUnsafe<{ n: number }[]>(
    "SELECT count(*)::int AS n FROM t6_member_update_statements",
  );
  return row?.n ?? 0;
}

beforeAll(async () => {
  await prisma.$executeRawUnsafe(
    "DROP TRIGGER IF EXISTS t6_count_member_updates ON members",
  );
  await prisma.$executeRawUnsafe(
    "CREATE TABLE IF NOT EXISTS t6_member_update_statements (at timestamptz NOT NULL DEFAULT now())",
  );
  await prisma.$executeRawUnsafe(
    "CREATE OR REPLACE FUNCTION t6_record_member_update() RETURNS trigger AS $$ BEGIN INSERT INTO t6_member_update_statements DEFAULT VALUES; RETURN NULL; END $$ LANGUAGE plpgsql",
  );
  await prisma.$executeRawUnsafe(
    "CREATE TRIGGER t6_count_member_updates AFTER UPDATE ON members FOR EACH STATEMENT EXECUTE FUNCTION t6_record_member_update()",
  );
});

beforeEach(async () => {
  currentHeaders.value = new Headers();
  await resetDatabase();
  await prisma.$executeRawUnsafe("DELETE FROM t6_member_update_statements");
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
  const superadmin = await createUser({
    email: "service@gatojs.example",
    role: "superadmin",
  });
  const orgAdmin = await createUser({ email: "org-admin@a.example" });
  const u = await createUser({ email: "u@a.example" });
  const ownerU = await createUser({ email: "owner@a.example" });
  const onlyB = await createUser({ email: "only@b.example" });
  const ownerB = await createUser({ email: "owner@b.example" });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: ownerB.id, role: "owner" },
      { userId: u.id, role: "member" },
      { userId: onlyB.id, role: "member" },
    ],
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: orgAdmin.id, role: "admin" },
      { userId: ownerU.id, role: "owner" },
    ],
  });
  const memberUInA = await addMember(orgA.id, u.id, "member");
  world = {
    admin,
    superadmin,
    orgAdmin,
    u,
    ownerU,
    onlyB,
    orgA,
    orgB,
    memberUInA,
  };
});

afterEach(() => {
  removeDevtoolsSink();
});

afterAll(async () => {
  await prisma.$executeRawUnsafe(
    "DROP TRIGGER IF EXISTS t6_count_member_updates ON members",
  );
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS t6_record_member_update()",
  );
  await prisma.$executeRawUnsafe(
    "DROP TABLE IF EXISTS t6_member_update_statements",
  );
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("users.set-organization-role on the database under F", () => {
  it("a global admin sets U to accountant in A: result, row and one role-changed event", async () => {
    await signInAs(world.admin.id, world.orgA.id);

    const result = await setOrganizationRoleCommand({
      userId: world.u.id,
      role: "accountant",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: world.u.id, role: "accountant" },
    });
    expect(await rolesOf(world.u.id)).toEqual({
      [world.orgA.id]: "accountant",
      [world.orgB.id]: "member",
    });
    expect(roleChangedEvents()).toEqual([
      expect.objectContaining({
        organizationId: world.orgA.id,
        rejected: null,
        payload: {
          memberId: world.memberUInA,
          userId: world.u.id,
          previousRole: "member",
          role: "accountant",
        },
      }),
    ]);
    expect(await memberUpdateStatements()).toBe(1);
  });

  it("role owner is not assignable: row unchanged and no event", async () => {
    await signInAs(world.admin.id, world.orgA.id);

    const result = await setOrganizationRoleCommand({
      userId: world.u.id,
      role: "owner",
    });

    expect(result).toEqual(RESULTS.roleNotAssignable);
    expect(await rolesOf(world.u.id)).toEqual({
      [world.orgA.id]: "member",
      [world.orgB.id]: "member",
    });
    expect(roleChangedEvents()).toEqual([]);
    expect(await memberUpdateStatements()).toBe(0);
  });

  it("the undeclared role boss is not assignable", async () => {
    await signInAs(world.admin.id, world.orgA.id);

    const result = await setOrganizationRoleCommand({
      userId: world.u.id,
      role: "boss",
    });

    expect(result).toEqual(RESULTS.roleNotAssignable);
    expect((await rolesOf(world.u.id))[world.orgA.id]).toBe("member");
  });

  it("an owner of A is locked: row unchanged and no event", async () => {
    await signInAs(world.admin.id, world.orgA.id);

    const result = await setOrganizationRoleCommand({
      userId: world.ownerU.id,
      role: "admin",
    });

    expect(result).toEqual(RESULTS.ownerRoleLocked);
    expect(await rolesOf(world.ownerU.id)).toEqual({
      [world.orgA.id]: "owner",
    });
    expect(roleChangedEvents()).toEqual([]);
  });

  it.each(["owner,member", "member, owner"])(
    "a stored role list %s counts as owner and stays as it is",
    async (stored) => {
      const listed = await createUser({ email: "listed@a.example" });
      await addMember(world.orgA.id, listed.id, stored);
      await signInAs(world.admin.id, world.orgA.id);

      const result = await setOrganizationRoleCommand({
        userId: listed.id,
        role: "accountant",
      });

      expect(result).toEqual(RESULTS.ownerRoleLocked);
      expect(await rolesOf(listed.id)).toEqual({ [world.orgA.id]: stored });
      expect(roleChangedEvents()).toEqual([]);
    },
  );

  it("a stored role of 65 characters is refused before any write and emits nothing", async () => {
    const stored = "r".repeat(65);
    const legacy = await createUser({ email: "legacy@a.example" });
    await addMember(world.orgA.id, legacy.id, stored);
    await signInAs(world.admin.id, world.orgA.id);

    const result = await setOrganizationRoleCommand({
      userId: legacy.id,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.failed);
    expect(await rolesOf(legacy.id)).toEqual({ [world.orgA.id]: stored });
    expect(roleChangedEvents()).toEqual([]);
    expect(await memberUpdateStatements()).toBe(0);
  });

  it("a user who is a member of B only is not a member of A", async () => {
    await signInAs(world.admin.id, world.orgA.id);

    const result = await setOrganizationRoleCommand({
      userId: world.onlyB.id,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.notAMember);
    expect(await rolesOf(world.onlyB.id)).toEqual({
      [world.orgB.id]: "member",
    });
    expect(roleChangedEvents()).toEqual([]);
  });

  it("the unchanged role member succeeds without an UPDATE on members and without an event", async () => {
    await signInAs(world.admin.id, world.orgA.id);

    const result = await setOrganizationRoleCommand({
      userId: world.u.id,
      role: "member",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: world.u.id, role: "member" },
    });
    expect(await memberUpdateStatements()).toBe(0);
    expect(roleChangedEvents()).toEqual([]);
  });

  it("an organization admin who is not a global admin is denied", async () => {
    await signInAs(world.orgAdmin.id, world.orgA.id);

    const result = await setOrganizationRoleCommand({
      userId: world.u.id,
      role: "office-admin",
    });

    expect(result).toEqual(RESULTS.denied);
    expect((await rolesOf(world.u.id))[world.orgA.id]).toBe("member");
    expect(roleChangedEvents()).toEqual([]);
  });

  it("a superadmin in service mode in A must confirm, and a confirmation for A lets the change through", async () => {
    await signInAs(world.superadmin.id, world.orgA.id);

    const unconfirmed = await setOrganizationRoleCommand({
      userId: world.u.id,
      role: "accountant",
    });

    expect(unconfirmed).toEqual(RESULTS.serviceMode);
    expect((await rolesOf(world.u.id))[world.orgA.id]).toBe("member");

    const confirmed = await setOrganizationRoleCommand(
      { userId: world.u.id, role: "accountant" },
      { serviceModeConfirmed: true, organizationId: world.orgA.id },
    );

    expect(confirmed).toEqual({
      success: true,
      data: { userId: world.u.id, role: "accountant" },
    });
    expect((await rolesOf(world.u.id))[world.orgA.id]).toBe("accountant");
  });

  it("an impersonating global admin is blocked and nothing changes", async () => {
    await signInAs(world.admin.id, world.orgA.id, world.superadmin.id);

    const result = await setOrganizationRoleCommand({
      userId: world.u.id,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.impersonating);
    expect((await rolesOf(world.u.id))[world.orgA.id]).toBe("member");
    expect(roleChangedEvents()).toEqual([]);
  });

  it("isolation: U is a member of A and B, active A, accountant changes A only", async () => {
    await signInAs(world.admin.id, world.orgA.id);

    await setOrganizationRoleCommand({
      userId: world.u.id,
      role: "accountant",
    });

    expect(await rolesOf(world.u.id)).toEqual({
      [world.orgA.id]: "accountant",
      [world.orgB.id]: "member",
    });
    expect(roleChangedEvents().map((event) => event.organizationId)).toEqual([
      world.orgA.id,
    ]);
  });
});
