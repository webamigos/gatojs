import { getCookieCache } from "better-auth/cookies";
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

const { requestState, ROLES } = vi.hoisted(() => ({
  requestState: { headers: new Headers() },
  ROLES: {
    organizationRoles: {
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowy" },
        permissions: [],
      },
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: { ...ROLES, security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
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

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs } from "@/test/logs";
import { acceptInvitationCommand } from "../commands/accept-invitation-command";
import { getOrganizationMembersQuery } from "../queries/organization-queries";

const ORIGIN = "http://localhost:3000";
const ID_LENGTH = 36;
const PASSWORD = "password-123456";
const ACCEPT = "/organization/accept-invitation";

interface Invited {
  id: string;
  linkValue: string;
  acceptUrl: string;
  response: string;
}

const recordedEvents: { name: string }[] = [];

let world: { orgA: string; orgB: string; ownerId: string; ownerCookie: string };

function request(
  path: string,
  options: { cookie?: string; body?: unknown } = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: options.body === undefined ? "GET" : "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        cookie: options.cookie ?? "",
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    }),
  );
}

async function signedCookie(token: string): Promise<string> {
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

async function cookieOf(
  userId: string,
  activeOrganizationId: string | null = null,
): Promise<string> {
  const { id } = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id },
    select: { token: true },
  });
  return signedCookie(token);
}

async function person(input: {
  email: string;
  emailVerified: boolean;
}): Promise<{ id: string; cookie: string }> {
  const { id } = await createUser({ email: input.email });
  await prisma.user.update({
    where: { id },
    data: { emailVerified: input.emailVerified },
  });
  return { id, cookie: await cookieOf(id) };
}

async function cachedSessionOf(cookie: string) {
  const cached = await getCookieCache(new Headers({ cookie }), {
    secret: process.env.BETTER_AUTH_SECRET ?? "",
  });
  return {
    userId: cached?.user.id,
    emailVerified: cached?.user.emailVerified,
    impersonatedBy: cached?.session.impersonatedBy ?? null,
  };
}

function cookiesSetBy(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .join("; ");
}

async function signInWithCachedSession(emailVerified: boolean) {
  const { user } = await auth.api.createUser({
    body: { name: "Anna", email: "anna@example.com", password: PASSWORD },
  });
  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerified },
  });
  const cookie = cookiesSetBy(
    await request("/sign-in/email", {
      body: { email: "anna@example.com", password: PASSWORD },
    }),
  );
  expect(await cachedSessionOf(cookie)).toEqual({
    userId: user.id,
    emailVerified,
    impersonatedBy: null,
  });
  return { id: user.id, cookie };
}

async function signOutKeepingCookies(person: {
  id: string;
  cookie: string;
}): Promise<void> {
  const response = await request("/sign-out", {
    cookie: person.cookie,
    body: {},
  });
  expect(response.status).toBe(200);
  expect(await prisma.session.count({ where: { userId: person.id } })).toBe(0);
}

async function invite(
  organizationId: string,
  email = "anna@example.com",
): Promise<Invited> {
  mailCapture.clear();
  const response = await request("/organization/invite-member", {
    cookie: world.ownerCookie,
    body: { email, role: "accountant", organizationId },
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(mailCapture.sent).toHaveLength(1);
  const { acceptUrl } = mailCapture.sent[0]?.props as { acceptUrl: string };
  return {
    id: (JSON.parse(text) as { id: string }).id,
    linkValue: new URL(acceptUrl).pathname.split("/").at(-1) ?? "",
    acceptUrl,
    response: text,
  };
}

function accept(cookie: string, invitationId: unknown): Promise<Response> {
  return request(ACCEPT, { cookie, body: { invitationId } });
}

function membershipsOf(userId: string) {
  return prisma.member.findMany({
    where: { userId },
    select: { organizationId: true, role: true },
  });
}

async function statusOf(id: string): Promise<string> {
  const { status } = await prisma.invitation.findUniqueOrThrow({
    where: { id },
    select: { status: true },
  });
  return status;
}

async function expectRefused(
  response: Response,
  expected: { status: number; code: string },
  invitationId: string,
): Promise<void> {
  expect(response.status).toBe(expected.status);
  expect(await response.json()).toMatchObject({ code: expected.code });
  expect(await prisma.member.count()).toBe(2);
  expect(await statusOf(invitationId)).toBe("pending");
}

const INVALID = { status: 403, code: "INVITATION_INVALID" };

beforeEach(async () => {
  await resetDatabase();
  recordedEvents.length = 0;
  mailCapture.clear();
  requestState.headers = new Headers();
  installDevtoolsSink(
    {
      record: (kind, data) => {
        if (kind === "event") {
          recordedEvents.push(data as { name: string });
        }
      },
    },
    vi.fn(),
  );
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  world = {
    orgA: orgA.id,
    orgB: orgB.id,
    ownerId: owner.id,
    ownerCookie: await cookieOf(owner.id, orgA.id),
  };
});

afterEach(() => {
  removeDevtoolsSink();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("accepting over HTTP before the address is confirmed", () => {
  it("needs the link value from the mail", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id } = await invite(world.orgA);

    await expectRefused(await accept(anna.cookie, id), INVALID, id);
  });

  it("accepts the link value from the mail and joins with the invited role", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id, linkValue } = await invite(world.orgA);

    const response = await accept(anna.cookie, linkValue);

    expect(response.status).toBe(200);
    expect(await membershipsOf(anna.id)).toEqual([
      { organizationId: world.orgA, role: "accountant" },
    ]);
    expect(await statusOf(id)).toBe("accepted");
  });

  it("matches each proof to its own invitation", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const first = await invite(world.orgA);
    const second = await invite(world.orgB);

    await expectRefused(
      await accept(anna.cookie, first.id + second.linkValue.slice(ID_LENGTH)),
      INVALID,
      first.id,
    );
    await expectRefused(
      await accept(anna.cookie, second.id + first.linkValue.slice(ID_LENGTH)),
      INVALID,
      second.id,
    );
  });

  it("joins only until the invitation expires", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id, linkValue } = await invite(world.orgA);
    await prisma.invitation.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() - 60 * 60 * 1000) },
    });

    await expectRefused(
      await accept(anna.cookie, linkValue),
      { status: 400, code: "INVITATION_NOT_FOUND" },
      id,
    );
  });

  it("keeps one membership when the link value is used again", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { linkValue } = await invite(world.orgA);

    await accept(anna.cookie, linkValue);
    const second = await accept(anna.cookie, linkValue);

    expect(second.status).toBe(400);
    expect(await second.json()).toMatchObject({ code: "INVITATION_NOT_FOUND" });
    expect(await membershipsOf(anna.id)).toHaveLength(1);
  });

  it.each([
    ["a one-character proof", (value: string) => value.slice(0, ID_LENGTH + 2)],
    ["an empty proof", (value: string) => value.slice(0, ID_LENGTH + 1)],
    ["a longer proof", (value: string) => `${value}A`],
    [
      "a dot instead of the underscore",
      (value: string) =>
        `${value.slice(0, ID_LENGTH)}.${value.slice(ID_LENGTH + 1)}`,
    ],
  ])("answers 400 to a link value with %s", async (_label, change) => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id, linkValue } = await invite(world.orgA);

    await expectRefused(
      await accept(anna.cookie, change(linkValue)),
      { status: 400, code: "core.invalid-input" },
      id,
    );
  });
});

describe("accepting over HTTP with a confirmed address", () => {
  it.each([
    ["the bare id", ({ id }: Invited) => id],
    ["the link value", ({ linkValue }: Invited) => linkValue],
  ])("accepts %s", async (_label, valueOf) => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: true,
    });
    const invited = await invite(world.orgA);

    const response = await accept(anna.cookie, valueOf(invited));

    expect(response.status).toBe(200);
    expect(await membershipsOf(anna.id)).toEqual([
      { organizationId: world.orgA, role: "accountant" },
    ]);
    expect(await statusOf(invited.id)).toBe("accepted");
  });
});

describe("the confirmation of the address is read from the database", () => {
  it("needs the link value when the stored address is not confirmed", async () => {
    const anna = await signInWithCachedSession(true);
    const { id } = await invite(world.orgA);
    await prisma.user.update({
      where: { id: anna.id },
      data: { emailVerified: false },
    });

    await expectRefused(await accept(anna.cookie, id), INVALID, id);
  });

  it("accepts the id once the address is confirmed", async () => {
    const anna = await signInWithCachedSession(false);
    const { id } = await invite(world.orgA);
    await prisma.user.update({
      where: { id: anna.id },
      data: { emailVerified: true },
    });

    expect((await accept(anna.cookie, id)).status).toBe(200);
    expect(await statusOf(id)).toBe("accepted");
  });
});

describe("accepting over HTTP belongs to the invited person", () => {
  it.each([
    [
      "a confirmed",
      true,
      {
        status: 403,
        code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
      },
    ],
    ["an unconfirmed", false, INVALID],
  ])(
    "matches the link value to the invited address, asked from %s other address",
    async (_label, emailVerified, expected) => {
      const eve = await person({ email: "eve@example.com", emailVerified });
      const { id, linkValue } = await invite(world.orgA);

      await expectRefused(await accept(eve.cookie, linkValue), expected, id);
    },
  );

  it("needs a session", async () => {
    const { id, linkValue } = await invite(world.orgA);

    const response = await accept("", linkValue);

    expect(response.status).toBe(401);
    expect(await prisma.member.count()).toBe(2);
    expect(await statusOf(id)).toBe("pending");
  });

  it.each([true, false])(
    "needs the invited person's own session (address confirmed: %s)",
    async (emailVerified) => {
      const anna = await person({ email: "anna@example.com", emailVerified });
      const { id, linkValue } = await invite(world.orgA);
      await prisma.session.updateMany({
        where: { userId: anna.id },
        data: { impersonatedBy: world.ownerId },
      });

      await expectRefused(
        await accept(anna.cookie, linkValue),
        { status: 403, code: "IMPERSONATION_BLOCKED" },
        id,
      );
    },
  );
});

describe("accepting on the server without an HTTP request", () => {
  it("auth.api.acceptInvitation joins with the link value", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id, linkValue } = await invite(world.orgA);
    const headers = new Headers({ cookie: anna.cookie });

    await expect(
      auth.api.acceptInvitation({ headers, body: { invitationId: id } }),
    ).rejects.toMatchObject({
      statusCode: 403,
      body: { code: "INVITATION_INVALID" },
    });
    expect(await membershipsOf(anna.id)).toEqual([]);
    expect(await statusOf(id)).toBe("pending");

    await auth.api.acceptInvitation({
      headers,
      body: { invitationId: linkValue },
    });
    expect(await membershipsOf(anna.id)).toEqual([
      { organizationId: world.orgA, role: "accountant" },
    ]);
  });

  it("acceptInvitationCommand joins with the link value", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id, linkValue } = await invite(world.orgA);
    requestState.headers = new Headers({ cookie: anna.cookie });

    expect(await acceptInvitationCommand({ invitationId: linkValue })).toEqual({
      success: true,
      data: { organizationId: world.orgA },
    });
    expect(await membershipsOf(anna.id)).toEqual([
      { organizationId: world.orgA, role: "accountant" },
    ]);
    expect(await statusOf(id)).toBe("accepted");
  });

  it("acceptInvitationCommand matches the link value to its invitation and keeps proofs out of the log", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const first = await invite(world.orgA);
    const second = await invite(world.orgB);
    requestState.headers = new Headers({ cookie: anna.cookie });
    const foreignProof = second.linkValue.slice(ID_LENGTH);
    const logs = captureLogs();

    const results = [
      await acceptInvitationCommand({ invitationId: first.id }),
      await acceptInvitationCommand({ invitationId: first.id + foreignProof }),
    ];
    logs.restore();

    expect(results).toEqual([
      expect.objectContaining({
        success: false,
        code: "organizations.invitation-invalid",
      }),
      expect.objectContaining({
        success: false,
        code: "organizations.invitation-invalid",
      }),
    ]);
    expect(await membershipsOf(anna.id)).toEqual([]);
    expect(await statusOf(first.id)).toBe("pending");
    expect(JSON.stringify(logs.records)).not.toContain(foreignProof.slice(1));
  });
});

describe("a session that has ended", () => {
  const people: [string, boolean, (invited: Invited) => string][] = [
    ["an address to confirm and the id", false, ({ id }) => id],
    [
      "an address to confirm and the link value",
      false,
      ({ linkValue }) => linkValue,
    ],
    ["a confirmed address and the id", true, ({ id }) => id],
  ];

  async function expectUntouched(userId: string, invitationId: string) {
    expect(await membershipsOf(userId)).toEqual([]);
    expect(await prisma.member.count()).toBe(2);
    expect(await statusOf(invitationId)).toBe("pending");
  }

  describe.each(people)("with %s", (_label, emailVerified, valueOf) => {
    it("needs a new sign-in in acceptInvitationCommand", async () => {
      const anna = await signInWithCachedSession(emailVerified);
      const invited = await invite(world.orgA);
      await signOutKeepingCookies(anna);
      requestState.headers = new Headers({ cookie: anna.cookie });

      const result = await acceptInvitationCommand({
        invitationId: valueOf(invited),
      });

      expect(result).toMatchObject({ success: false });
      await expectUntouched(anna.id, invited.id);
    });

    it.each([
      [
        "acceptInvitation",
        (headers: Headers, value: string): Promise<unknown> =>
          auth.api.acceptInvitation({ headers, body: { invitationId: value } }),
      ],
      [
        "rejectInvitation",
        (headers: Headers, value: string): Promise<unknown> =>
          auth.api.rejectInvitation({ headers, body: { invitationId: value } }),
      ],
      [
        "getInvitation",
        (headers: Headers, value: string): Promise<unknown> =>
          auth.api.getInvitation({ headers, query: { id: value } }),
      ],
    ])(
      "asks to sign in again with SESSION_EXPIRED from auth.api.%s",
      async (_name, call) => {
        const anna = await signInWithCachedSession(emailVerified);
        const invited = await invite(world.orgA);
        await signOutKeepingCookies(anna);

        const outcome = await call(
          new Headers({ cookie: anna.cookie }),
          valueOf(invited),
        ).then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        );

        expect(outcome).toMatchObject({
          error: {
            status: "UNAUTHORIZED",
            body: { code: "SESSION_EXPIRED" },
          },
        });
        expect(JSON.stringify(outcome)).not.toContain("Org A");
        await expectUntouched(anna.id, invited.id);
      },
    );
  });

  it("needs a new sign-in in acceptInvitationCommand once the session has expired", async () => {
    const anna = await signInWithCachedSession(false);
    const { id } = await invite(world.orgA);
    await prisma.session.updateMany({
      where: { userId: anna.id },
      data: { expiresAt: new Date(Date.now() - 60 * 1000) },
    });
    requestState.headers = new Headers({ cookie: anna.cookie });

    const result = await acceptInvitationCommand({ invitationId: id });

    expect(result).toMatchObject({ success: false });
    await expectUntouched(anna.id, id);
  });

  it("needs the person's own sign-in in acceptInvitationCommand once an impersonation has ended", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: true,
    });
    const { id } = await invite(world.orgA);
    await prisma.session.updateMany({
      where: { userId: anna.id },
      data: { impersonatedBy: world.ownerId },
    });
    const cookie = `${anna.cookie}; ${cookiesSetBy(
      await request("/get-session", { cookie: anna.cookie }),
    )}`;
    expect(await cachedSessionOf(cookie)).toEqual({
      userId: anna.id,
      emailVerified: true,
      impersonatedBy: world.ownerId,
    });
    await prisma.session.deleteMany({ where: { userId: anna.id } });
    requestState.headers = new Headers({ cookie });

    const result = await acceptInvitationCommand({ invitationId: id });

    expect(result).toMatchObject({ success: false });
    await expectUntouched(anna.id, id);
  });
});

describe("a live session", () => {
  it.each([
    ["a confirmed address and the id", true, ({ id }: Invited) => id],
    [
      "an address to confirm and the link value",
      false,
      ({ linkValue }: Invited) => linkValue,
    ],
  ])(
    "joins through acceptInvitationCommand with %s",
    async (_label, emailVerified, valueOf) => {
      const anna = await signInWithCachedSession(emailVerified);
      const invited = await invite(world.orgA);
      requestState.headers = new Headers({ cookie: anna.cookie });

      const result = await acceptInvitationCommand({
        invitationId: valueOf(invited),
      });

      expect(result).toEqual({
        success: true,
        data: { organizationId: world.orgA },
      });
      expect(await membershipsOf(anna.id)).toEqual([
        { organizationId: world.orgA, role: "accountant" },
      ]);
      expect(await statusOf(invited.id)).toBe("accepted");
    },
  );
});

describe("where the proof is written", () => {
  it("only the mail carries it: the link is <APP_URL>/accept-invitation/<id>_<proof>", async () => {
    const { id, linkValue, acceptUrl, response } = await invite(world.orgA);

    expect(linkValue).toMatch(/^[0-9a-f-]{36}_[A-Za-z0-9_-]{43}$/);
    expect(linkValue.slice(0, ID_LENGTH)).toBe(id);
    expect(acceptUrl).toBe(
      `http://localhost:3000/accept-invitation/${linkValue}`,
    );
    expect(response).toContain(id);
    expect(response).not.toContain(linkValue.slice(ID_LENGTH + 1));
  });

  it("invitation lists, single reads, the members query, events and audit rows stay free of it", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: true,
    });
    const { id, linkValue } = await invite(world.orgA);
    const proof = linkValue.slice(ID_LENGTH + 1);
    expect(proof).toHaveLength(43);
    requestState.headers = new Headers({ cookie: world.ownerCookie });

    const reads = [
      await request(
        `/organization/list-invitations?organizationId=${world.orgA}`,
        { cookie: world.ownerCookie },
      ),
      await request(
        `/organization/get-full-organization?organizationId=${world.orgA}`,
        { cookie: world.ownerCookie },
      ),
      await request(`/organization/get-invitation?id=${id}`, {
        cookie: anna.cookie,
      }),
      await request("/organization/list-user-invitations", {
        cookie: anna.cookie,
      }),
    ];
    const texts = [
      ...(await Promise.all(reads.map((response) => response.text()))),
      JSON.stringify(await getOrganizationMembersQuery()),
    ];

    expect(reads.map((response) => response.status)).toEqual([
      200, 200, 200, 200,
    ]);
    for (const text of texts) {
      expect(text).toContain(id);
      expect(text).not.toContain(proof);
    }

    const accepted = await accept(anna.cookie, linkValue);
    const canceled = await invite(world.orgA, "eve@example.com");
    const cancelResponse = await request("/organization/cancel-invitation", {
      cookie: world.ownerCookie,
      body: { invitationId: canceled.id },
    });
    expect(accepted.status).toBe(200);
    expect(cancelResponse.status).toBe(200);
    expect(await accepted.text()).not.toContain(proof);
    expect(await cancelResponse.text()).not.toContain(
      canceled.linkValue.slice(ID_LENGTH + 1),
    );

    expect(recordedEvents.map((event) => event.name)).toEqual([
      "users.invited",
      "users.invitation-accepted",
      "organizations.member-added",
      "users.invited",
      "users.invitation-canceled",
    ]);
    const auditRows = await withoutTenantScope("test assertion", () =>
      prisma.auditLog.findMany(),
    );
    const invitationRows = await withoutTenantScope("test assertion", () =>
      prisma.invitation.findMany(),
    );
    for (const written of [recordedEvents, auditRows, invitationRows]) {
      const text = JSON.stringify(written);
      expect(text).toContain(id);
      expect(text).not.toContain(proof);
      expect(text).not.toContain(canceled.linkValue.slice(ID_LENGTH + 1));
    }
  });
});

describe.each([
  {
    action: "reading",
    statusAfter: "pending",
    send: (cookie: string, value: string) =>
      request(`/organization/get-invitation?id=${encodeURIComponent(value)}`, {
        cookie,
      }),
    call: (headers: Headers, value: string) =>
      auth.api.getInvitation({ headers, query: { id: value } }),
  },
  {
    action: "rejecting",
    statusAfter: "rejected",
    send: (cookie: string, value: string) =>
      request("/organization/reject-invitation", {
        cookie,
        body: { invitationId: value },
      }),
    call: (headers: Headers, value: string) =>
      auth.api.rejectInvitation({ headers, body: { invitationId: value } }),
  },
])("$action an invitation", ({ statusAfter, send, call }) => {
  it("needs the link value until the address is confirmed and keeps the invitation private", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id } = await invite(world.orgA);

    const response = await send(anna.cookie, id);
    const text = await response.clone().text();

    await expectRefused(response, INVALID, id);
    expect(text).not.toContain("Org A");
    expect(text).not.toContain("owner@example.com");
  });

  it("matches the proof to its own invitation until the address is confirmed", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const first = await invite(world.orgA);
    const second = await invite(world.orgB);

    await expectRefused(
      await send(anna.cookie, first.id + second.linkValue.slice(ID_LENGTH)),
      INVALID,
      first.id,
    );
  });

  it("works with the link value and keeps the proof out of the answer", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id, linkValue } = await invite(world.orgA);

    const response = await send(anna.cookie, linkValue);
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(text).toContain(id);
    expect(text).not.toContain(linkValue.slice(ID_LENGTH + 1));
    expect(await statusOf(id)).toBe(statusAfter);
    expect(await prisma.member.count()).toBe(2);
  });

  it.each([
    ["the bare id", ({ id }: Invited) => id],
    ["the link value", ({ linkValue }: Invited) => linkValue],
  ])("works with %s for a confirmed address", async (_label, valueOf) => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: true,
    });
    const invited = await invite(world.orgA);

    const response = await send(anna.cookie, valueOf(invited));

    expect(response.status).toBe(200);
    expect(await response.text()).toContain(invited.id);
    expect(await statusOf(invited.id)).toBe(statusAfter);
  });

  it.each([
    [
      "a confirmed",
      true,
      { status: 403, code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION" },
    ],
    ["an unconfirmed", false, INVALID],
  ])(
    "matches the link value to the invited address, asked from %s other address",
    async (_label, emailVerified, expected) => {
      const eve = await person({ email: "eve@example.com", emailVerified });
      const { id, linkValue } = await invite(world.orgA);

      await expectRefused(await send(eve.cookie, linkValue), expected, id);
    },
  );

  it("needs a session", async () => {
    const { id, linkValue } = await invite(world.orgA);

    expect((await send("", linkValue)).status).toBe(401);
    expect(await statusOf(id)).toBe("pending");
  });

  it("answers 400 to a malformed link value", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id, linkValue } = await invite(world.orgA);

    await expectRefused(
      await send(anna.cookie, `${linkValue}A`),
      { status: 400, code: "core.invalid-input" },
      id,
    );
  });

  it("follows the same rule for a server call without an HTTP request", async () => {
    const anna = await person({
      email: "anna@example.com",
      emailVerified: false,
    });
    const { id, linkValue } = await invite(world.orgA);
    const headers = new Headers({ cookie: anna.cookie });

    await expect(call(headers, id)).rejects.toMatchObject({
      statusCode: 403,
      body: { code: "INVITATION_INVALID" },
    });
    expect(await statusOf(id)).toBe("pending");
    await call(headers, linkValue);
    expect(await statusOf(id)).toBe(statusAfter);
  });
});

describe("canceling an invitation", () => {
  it("takes the invitation id and answers a link value with 400", async () => {
    const { id, linkValue } = await invite(world.orgA);

    const response = await request("/organization/cancel-invitation", {
      cookie: world.ownerCookie,
      body: { invitationId: linkValue },
    });

    await expectRefused(
      response,
      { status: 400, code: "core.invalid-input" },
      id,
    );
  });
});
