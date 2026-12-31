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
  process.env.MULTI_ORG = "true";
  return { requestState: { headers: new Headers() } };
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
}));
// WHY: one slow answer of Redis moves the counting to the memory of the process between two
// clicks, and the second click is then the first one there. Without Redis the count stays in one place.
vi.mock("@/shared/lib/redis/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/redis/client")>()),
  getRedisClient: vi.fn(async () => null),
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

import {
  backendPid,
  firstPidBlockedBy,
} from "@/features/users/__tests__/lock-interleave-fixture";
import { auth } from "@/shared/lib/auth";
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
import { acceptInvitationCommand } from "../accept-invitation-command";
import { resendInvitationCommand } from "../resend-invitation-command";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const TOMORROW = new Date("2026-12-24T12:00:00.000Z");
const YESTERDAY = new Date("2026-12-22T12:00:00.000Z");
const IN_48_HOURS = new Date("2026-12-25T12:00:00.000Z");

const NOT_PENDING = {
  success: false,
  code: "organizations.invitation-not-pending",
  error: "This invitation is no longer pending. Refresh the page.",
};
const LIMITED = {
  success: false,
  code: "organizations.invitation-resend-limit",
  error: "This invitation was sent recently. Try again later.",
};

const OTHER_ACTIVE = {
  success: false,
  code: "organizations.invitation-other-active",
  error:
    "Another invitation for this address is still valid. Send that one again or cancel it.",
};

const recordedEvents: { name: string; organizationId: string }[] = [];

let world: {
  ownerA: string;
  ownerB: string;
  memberA: string;
  superadmin: string;
  orgA: string;
  orgB: string;
};

async function activateSession(sessionId: string): Promise<void> {
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  requestState.headers = new Headers({ cookie: signed.split(";")[0] ?? "" });
}

async function signInAs(
  userId: string,
  activeOrganizationId: string | null,
  impersonatedBy: string | null = null,
): Promise<void> {
  const { id } = await createSession({ userId, activeOrganizationId });
  await prisma.session.update({ where: { id }, data: { impersonatedBy } });
  await activateSession(id);
}

async function invitationOf(
  organization: "A" | "B",
  overrides: Partial<Parameters<typeof createInvitation>[0]> = {},
): Promise<string> {
  const { id } = await createInvitation({
    organizationId: organization === "A" ? world.orgA : world.orgB,
    inviterId: organization === "A" ? world.ownerA : world.ownerB,
    email: "bob@example.com",
    expiresAt: TOMORROW,
    ...overrides,
  });
  return id;
}

function invitationsOf(organizationId: string) {
  return prisma.invitation.findMany({
    where: { organizationId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      expiresAt: true,
      inviterId: true,
    },
  });
}

async function storedState(id: string, organizationId: string) {
  return prisma.invitation.findFirstOrThrow({
    where: { id, organizationId },
    select: { status: true, expiresAt: true },
  });
}

function linkIn(html: string | undefined): string {
  const [, value] =
    /href="http:\/\/localhost:3000\/accept-invitation\/([^"]+)"/.exec(
      html ?? "",
    ) ?? [];
  if (value === undefined) {
    throw new Error("The mail has no invitation link");
  }
  return value;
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
  const memberA = await createUser({ email: "mark@a.example" });
  const ownerB = await createUser({ email: "bruno@b.example" });
  const superadmin = await createUser({
    email: "support@example.com",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: ownerA.id, role: "owner" },
      { userId: memberA.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: ownerB.id, role: "owner" }],
  });
  world = {
    ownerA: ownerA.id,
    ownerB: ownerB.id,
    memberA: memberA.id,
    superadmin: superadmin.id,
    orgA: orgA.id,
    orgB: orgB.id,
  };
  await signInAs(ownerA.id, orgA.id);
});

afterEach(() => {
  removeDevtoolsSink();
  vi.useRealTimers();
});

afterAll(async () => {
  outbox.restore();
  await prisma.$disconnect();
});

describe("sending an invitation again on a real database", () => {
  it("sends the same link to the same address and extends the same row", async () => {
    const invited = await auth.api.createInvitation({
      headers: requestState.headers,
      body: { email: "bob@example.com", role: "member" },
    });
    vi.setSystemTime(new Date("2026-12-24T09:30:00.000Z"));

    const result = await resendInvitationCommand({ invitationId: invited.id });

    expect(result).toEqual({
      success: true,
      data: { invitationId: invited.id },
    });
    expect(outbox.sent.map(({ to, subject }) => [to, subject])).toEqual([
      ["bob@example.com", expect.stringContaining("Org A")],
      ["bob@example.com", "Invitation to Org A"],
    ]);
    const [first, second] = outbox.sent;
    expect(linkIn(second?.html)).toBe(linkIn(first?.html));
    expect(linkIn(second?.html).startsWith(`${invited.id}_`)).toBe(true);
    expect(second?.text).toContain(
      "olga invites you to the organization Org A.",
    );
    expect(await invitationsOf(world.orgA)).toEqual([
      {
        id: invited.id,
        email: "bob@example.com",
        role: "member",
        status: "pending",
        expiresAt: new Date("2026-12-26T09:30:00.000Z"),
        inviterId: world.ownerA,
      },
    ]);
    expect(recordedEvents.map(({ name }) => name)).toEqual([
      "users.invited",
      "users.invitation-resent",
    ]);
  });

  it("an expired invitation can be accepted with the link from the new mail", async () => {
    const id = await invitationOf("A", { expiresAt: YESTERDAY });
    const bob = await createUser({ email: "bob@example.com" });
    await signInAs(bob.id, null);
    expect(await acceptInvitationCommand({ invitationId: id })).toMatchObject({
      success: false,
    });
    await signInAs(world.ownerA, world.orgA);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });

    expect(await invitationsOf(world.orgA)).toEqual([
      {
        id,
        email: "bob@example.com",
        role: "member",
        status: "pending",
        expiresAt: IN_48_HOURS,
        inviterId: world.ownerA,
      },
    ]);
    await signInAs(bob.id, null);
    expect(
      await acceptInvitationCommand({
        invitationId: linkIn(outbox.sent[0]?.html),
      }),
    ).toEqual({ success: true, data: { organizationId: world.orgA } });
    expect(
      await prisma.member.findMany({
        where: { userId: bob.id },
        select: { organizationId: true, role: true },
      }),
    ).toEqual([{ organizationId: world.orgA, role: "member" }]);
  });

  it("an owner of A cannot send an invitation of B, and B can still send it", async () => {
    const foreign = await invitationOf("B");
    const own = await invitationOf("A");

    expect(await resendInvitationCommand({ invitationId: foreign })).toEqual(
      NOT_PENDING,
    );
    expect(
      await resendInvitationCommand({
        invitationId: "11111111-1111-4111-8111-111111111111",
      }),
    ).toEqual(NOT_PENDING);
    expect(outbox.sent).toEqual([]);
    expect(await storedState(foreign, world.orgB)).toEqual({
      status: "pending",
      expiresAt: TOMORROW,
    });

    await signInAs(world.ownerB, world.orgB);
    expect(await resendInvitationCommand({ invitationId: foreign })).toEqual({
      success: true,
      data: { invitationId: foreign },
    });
    expect(outbox.sent.map(({ subject }) => subject)).toEqual([
      "Invitation to Org B",
    ]);
    expect(await storedState(foreign, world.orgB)).toEqual({
      status: "pending",
      expiresAt: IN_48_HOURS,
    });
    expect(await storedState(own, world.orgA)).toEqual({
      status: "pending",
      expiresAt: TOMORROW,
    });
    expect(
      recordedEvents.map(({ name, organizationId }) => [name, organizationId]),
    ).toEqual([["users.invitation-resent", world.orgB]]);
  });

  it("an invitation canceled between the read and the write is not sent", async () => {
    const id = await invitationOf("A");
    let sending: ReturnType<typeof resendInvitationCommand> | undefined;

    await prisma.$transaction(
      async (tx) => {
        const pid = await backendPid(tx);
        await tx.invitation.update({
          where: { id, organizationId: world.orgA },
          data: { status: "canceled" },
        });
        sending = resendInvitationCommand({ invitationId: id });
        await Promise.race([
          firstPidBlockedBy(pid),
          sending.then(() => {
            throw new Error("the command did not wait for the invitation row");
          }),
        ]);
      },
      { timeout: 15_000 },
    );

    expect(await sending).toEqual(NOT_PENDING);
    expect(outbox.sent).toEqual([]);
    expect(recordedEvents).toEqual([]);
    expect(await storedState(id, world.orgA)).toEqual({
      status: "canceled",
      expiresAt: TOMORROW,
    });
  });

  it.each(["accepted", "canceled"] as const)(
    "an invitation with the status %s is not sent",
    async (status) => {
      const id = await invitationOf("A", { status });

      expect(await resendInvitationCommand({ invitationId: id })).toEqual(
        NOT_PENDING,
      );
      expect(outbox.sent).toEqual([]);
      expect(await storedState(id, world.orgA)).toEqual({
        status,
        expiresAt: TOMORROW,
      });
    },
  );

  it("a person who joined in the meantime gets no mail, whatever the letter case of the address", async () => {
    const id = await invitationOf("A", { email: "Mark@A.example" });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: false,
      code: "organizations.invitation-already-member",
      error: "This person is already a member of the organization",
    });
    expect(outbox.sent).toEqual([]);
    expect(await storedState(id, world.orgA)).toEqual({
      status: "pending",
      expiresAt: TOMORROW,
    });
  });

  it("an address that only looks similar to the one of a member is not taken for a member", async () => {
    const id = await invitationOf("A", { email: "m_rk@a.example" });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(outbox.sent.map(({ to }) => to)).toEqual(["m_rk@a.example"]);
  });

  it("an expired admin invitation is refused while a member invitation for the same address is valid, and sent once that one is canceled", async () => {
    const expiredAdmin = await invitationOf("A", {
      email: "Anna@example.com",
      role: "admin",
      expiresAt: YESTERDAY,
    });
    const validMember = await invitationOf("A", { email: "anna@example.com" });

    expect(
      await resendInvitationCommand({ invitationId: expiredAdmin }),
    ).toEqual(OTHER_ACTIVE);
    expect(outbox.sent).toEqual([]);
    expect(recordedEvents).toEqual([]);
    expect(await storedState(expiredAdmin, world.orgA)).toEqual({
      status: "pending",
      expiresAt: YESTERDAY,
    });
    expect(await storedState(validMember, world.orgA)).toEqual({
      status: "pending",
      expiresAt: TOMORROW,
    });

    await prisma.invitation.update({
      where: { id: validMember, organizationId: world.orgA },
      data: { status: "canceled" },
    });
    expect(
      await resendInvitationCommand({ invitationId: expiredAdmin }),
    ).toEqual({ success: true, data: { invitationId: expiredAdmin } });
    expect(outbox.sent.map(({ to }) => to)).toEqual(["Anna@example.com"]);
    expect(await storedState(expiredAdmin, world.orgA)).toEqual({
      status: "pending",
      expiresAt: IN_48_HOURS,
    });
  });

  it("the valid invitation is sent again beside an expired one for the same address", async () => {
    await invitationOf("A", {
      email: "Anna@example.com",
      role: "admin",
      expiresAt: YESTERDAY,
    });
    const valid = await invitationOf("A", { email: "anna@example.com" });

    expect(await resendInvitationCommand({ invitationId: valid })).toEqual({
      success: true,
      data: { invitationId: valid },
    });
    expect(outbox.sent.map(({ to }) => to)).toEqual(["anna@example.com"]);
  });

  it("a valid invitation for the same address in another organization is no reason to refuse", async () => {
    const own = await invitationOf("A", { email: "anna@example.com" });
    const foreign = await invitationOf("B", { email: "anna@example.com" });

    expect(await resendInvitationCommand({ invitationId: own })).toEqual({
      success: true,
      data: { invitationId: own },
    });
    expect(outbox.sent).toHaveLength(1);
    expect(await storedState(foreign, world.orgB)).toEqual({
      status: "pending",
      expiresAt: TOMORROW,
    });
  });

  it.each(["an_a@example.com", "an%a@example.com"])(
    "for %s a valid invitation for anna@example.com is no reason to refuse",
    async (email) => {
      await invitationOf("A", { email: "anna@example.com" });
      const id = await invitationOf("A", { email });

      expect(await resendInvitationCommand({ invitationId: id })).toEqual({
        success: true,
        data: { invitationId: id },
      });
      expect(outbox.sent.map(({ to }) => to)).toEqual([email]);
    },
  );

  it("a member of the organization is denied", async () => {
    const id = await invitationOf("A");
    await signInAs(world.memberA, world.orgA);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    expect(outbox.sent).toEqual([]);
    expect(await storedState(id, world.orgA)).toEqual({
      status: "pending",
      expiresAt: TOMORROW,
    });
  });

  it("a second click sends nothing, another invitation is not affected", async () => {
    const id = await invitationOf("A");
    const other = await invitationOf("A", { email: "carol@example.com" });
    await resendInvitationCommand({ invitationId: id });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      LIMITED,
    );
    expect(await resendInvitationCommand({ invitationId: other })).toEqual({
      success: true,
      data: { invitationId: other },
    });
    expect(outbox.sent.map(({ to }) => to)).toEqual([
      "bob@example.com",
      "carol@example.com",
    ]);
  });

  it("a superadmin outside the organization needs the confirmation, then the mail goes out in their name", async () => {
    const id = await invitationOf("A");
    await signInAs(world.superadmin, world.orgA);
    const unconfirmed = {
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    };

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      unconfirmed,
    );
    expect(
      await resendInvitationCommand(
        { invitationId: id },
        { serviceModeConfirmed: true, organizationId: world.orgB },
      ),
    ).toEqual(unconfirmed);
    expect(outbox.sent).toEqual([]);

    expect(
      await resendInvitationCommand(
        { invitationId: id },
        { serviceModeConfirmed: true, organizationId: world.orgA },
      ),
    ).toEqual({ success: true, data: { invitationId: id } });
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]?.text).toContain(
      "support invites you to the organization Org A.",
    );
    expect(recordedEvents).toEqual([
      expect.objectContaining({
        name: "users.invitation-resent",
        organizationId: world.orgA,
        actorUserId: world.superadmin,
        serviceMode: true,
      }),
    ]);
  });

  it("while impersonating, sending again is blocked like inviting", async () => {
    const id = await invitationOf("A");
    await signInAs(world.ownerA, world.orgA, world.superadmin);

    await expect(
      auth.api.createInvitation({
        headers: requestState.headers,
        body: { email: "carol@example.com", role: "member" },
      }),
    ).rejects.toMatchObject({ body: { code: "IMPERSONATION_BLOCKED" } });
    expect(await resendInvitationCommand({ invitationId: id })).toMatchObject({
      success: false,
      code: "core.impersonation-blocked",
    });
    expect(outbox.sent).toEqual([]);
    expect(await storedState(id, world.orgA)).toEqual({
      status: "pending",
      expiresAt: TOMORROW,
    });
  });
});
