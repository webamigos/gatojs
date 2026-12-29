import { serializeSignedCookie } from "better-call";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { requestState } = vi.hoisted(() => {
  process.env.MULTI_ORG = "false";
  return { requestState: { headers: new Headers() } };
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});

import { captureMail } from "@/shared/lib/mail/testing";

const outbox = captureMail();

import { env } from "@/env";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { resendInvitationCommand } from "../resend-invitation-command";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const TOMORROW = new Date("2026-12-24T12:00:00.000Z");
const YESTERDAY = new Date("2026-12-22T12:00:00.000Z");
const IN_48_HOURS = new Date("2026-12-25T12:00:00.000Z");

const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};
const NOT_PENDING = {
  success: false,
  code: "organizations.invitation-not-pending",
  error: "This invitation is no longer pending. Refresh the page.",
};

const recordedEvents: { name: string; organizationId: string }[] = [];

let world: {
  ownerA: string;
  adminA: string;
  globalAdmin: string;
  superadmin: string;
  ownerB: string;
  orgA: string;
  orgB: string;
};

async function signInAs(
  userId: string,
  activeOrganizationId: string,
): Promise<void> {
  const { id } = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  requestState.headers = new Headers({ cookie: signed.split(";")[0] ?? "" });
}

async function invitationOf(
  organizationId: string,
  inviterId: string,
  expiresAt: Date = TOMORROW,
): Promise<string> {
  const { id } = await createInvitation({
    organizationId,
    inviterId,
    email: "bob@example.com",
    expiresAt,
  });
  return id;
}

async function storedState(id: string, organizationId: string) {
  return prisma.invitation.findFirstOrThrow({
    where: { id, organizationId },
    select: { status: true, expiresAt: true },
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await resetDatabase();
  outbox.clear();
  recordedEvents.length = 0;
  installDevtoolsSink(
    {
      record: (kind, data) => {
        if (kind === "event") {
          recordedEvents.push(data as (typeof recordedEvents)[number]);
        }
      },
    },
    vi.fn(),
  );
  const ownerA = await createUser({ email: "olga@a.example" });
  const adminA = await createUser({ email: "adam@a.example" });
  const globalAdmin = await createUser({
    email: "gina@a.example",
    role: "admin",
  });
  const superadmin = await createUser({
    email: "support@example.com",
    role: "superadmin",
  });
  const ownerB = await createUser({ email: "bruno@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: ownerA.id, role: "owner" },
      { userId: adminA.id, role: "admin" },
      { userId: globalAdmin.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: ownerB.id, role: "owner" }],
  });
  world = {
    ownerA: ownerA.id,
    adminA: adminA.id,
    globalAdmin: globalAdmin.id,
    superadmin: superadmin.id,
    ownerB: ownerB.id,
    orgA: orgA.id,
    orgB: orgB.id,
  };
});

afterEach(() => {
  removeDevtoolsSink();
  vi.useRealTimers();
});

afterAll(async () => {
  outbox.restore();
  await prisma.$disconnect();
});

describe("sending an invitation again with one organization", () => {
  it("runs with one organization", () => {
    expect(env.MULTI_ORG).toBe(false);
  });

  it.each([
    ["owner", "valid", "ownerA", TOMORROW],
    ["owner", "expired", "ownerA", YESTERDAY],
    ["admin", "valid", "adminA", TOMORROW],
  ] as const)(
    "an organization %s without a global role is denied for an invitation that is %s, and it keeps its date",
    async (_role, _state, who, expiresAt) => {
      const id = await invitationOf(world.orgA, world.ownerA, expiresAt);
      await signInAs(world[who], world.orgA);

      expect(await resendInvitationCommand({ invitationId: id })).toEqual(
        DENIED,
      );
      expect(await storedState(id, world.orgA)).toEqual({
        status: "pending",
        expiresAt,
      });
      expect(outbox.sent).toEqual([]);
      expect(recordedEvents).toEqual([]);
    },
  );

  it("a global admin who is a member sends it, and it lasts 48 hours", async () => {
    const id = await invitationOf(world.orgA, world.ownerA, YESTERDAY);
    await signInAs(world.globalAdmin, world.orgA);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(await storedState(id, world.orgA)).toEqual({
      status: "pending",
      expiresAt: IN_48_HOURS,
    });
    expect(outbox.sent.map(({ to }) => to)).toEqual(["bob@example.com"]);
    expect(
      recordedEvents.map(({ name, organizationId }) => [name, organizationId]),
    ).toEqual([["users.invitation-resent", world.orgA]]);
  });

  it("a superadmin outside the organization sends it with the service mode confirmation", async () => {
    const id = await invitationOf(world.orgA, world.ownerA);
    await signInAs(world.superadmin, world.orgA);

    expect(
      await resendInvitationCommand(
        { invitationId: id },
        { serviceModeConfirmed: true, organizationId: world.orgA },
      ),
    ).toEqual({ success: true, data: { invitationId: id } });
    expect(await storedState(id, world.orgA)).toEqual({
      status: "pending",
      expiresAt: IN_48_HOURS,
    });
  });

  it("a global admin of organization A cannot send an invitation of organization B", async () => {
    const foreign = await invitationOf(world.orgB, world.ownerB);
    await signInAs(world.globalAdmin, world.orgA);

    expect(await resendInvitationCommand({ invitationId: foreign })).toEqual(
      NOT_PENDING,
    );
    expect(await storedState(foreign, world.orgB)).toEqual({
      status: "pending",
      expiresAt: TOMORROW,
    });
    expect(outbox.sent).toEqual([]);
  });
});
