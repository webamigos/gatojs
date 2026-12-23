import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { envOverrides, stubProfile, ROLES } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  stubProfile: {
    id: "stub-account-1",
    email: "anna@example.com",
    name: "Anna",
    emailVerified: true,
  },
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
vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    gatoConfig: ROLES,
    moduleEvents: [],
    moduleCommandHooks: [],
    env: new Proxy(
      {},
      {
        get: (_target, key) =>
          typeof key === "string" && key in envOverrides
            ? envOverrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
    authPlugins: [stubSocialProvider({ id: "stub", profile: stubProfile })],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { resolveSignupMembership } from "@/features/organizations/services/signup-membership";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";

const ORIGIN = "http://localhost:3000";
const ID_LENGTH = 36;
const AN_HOUR_AGO = new Date(Date.now() - 60 * 60 * 1000);

interface Invited {
  id: string;
  linkValue: string;
}

let world: { orgA: string; orgB: string; ownerCookie: string };

function post(path: string, body: unknown, cookie = ""): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        ...(cookie === "" ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
  );
}

async function invite(
  organizationId: string,
  email = "anna@example.com",
): Promise<Invited> {
  mailCapture.clear();
  const response = await post(
    "/organization/invite-member",
    { email, role: "accountant", organizationId },
    world.ownerCookie,
  );
  expect(response.status).toBe(200);
  const { id } = (await response.json()) as { id: string };
  expect(mailCapture.sent).toHaveLength(1);
  const { acceptUrl } = mailCapture.sent[0]?.props as { acceptUrl: string };
  const linkValue = new URL(acceptUrl).pathname.split("/").at(-1) ?? "";
  return { id, linkValue };
}

function signUp(
  invitationId: unknown,
  email = "anna@example.com",
): Promise<Response> {
  return post("/sign-up/email", {
    name: "Anna",
    password: "password-123456",
    email,
    invitationId,
  });
}

async function statusOf(id: string): Promise<string> {
  const { status } = await prisma.invitation.findUniqueOrThrow({
    where: { id },
    select: { status: true },
  });
  return status;
}

function membershipsOf(email: string) {
  return prisma.member.findMany({
    where: { user: { email } },
    select: { organizationId: true, role: true },
  });
}

function errorOf(callback: Response | null): string | null {
  const location = callback?.headers.get("location") ?? "";
  return new URL(location, ORIGIN).searchParams.get("error");
}

async function expectRefused(response: Response): Promise<void> {
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    code: "INVITATION_INVALID",
    message: "The invitation is invalid or has expired",
  });
  expect(await prisma.user.count()).toBe(1);
  expect(await prisma.account.count()).toBe(0);
  expect(await prisma.member.count()).toBe(2);
  expect(await prisma.organization.count()).toBe(2);
}

beforeEach(async () => {
  envOverrides.AUTH_PUBLIC_SIGNUP = false;
  envOverrides.MULTI_ORG = false;
  Object.assign(stubProfile, {
    email: "anna@example.com",
    emailVerified: true,
  });
  await resetDatabase();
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
  const { id } = await createSession({
    userId: owner.id,
    activeOrganizationId: orgA.id,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  world = {
    orgA: orgA.id,
    orgB: orgB.id,
    ownerCookie: signed.split(";")[0] ?? "",
  };
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe.each([
  { publicSignup: false, multiOrg: false },
  { publicSignup: false, multiOrg: true },
  { publicSignup: true, multiOrg: false },
  { publicSignup: true, multiOrg: true },
])(
  "password sign-up with an invitation, AUTH_PUBLIC_SIGNUP=$publicSignup, MULTI_ORG=$multiOrg",
  ({ publicSignup, multiOrg }) => {
    beforeEach(() => {
      envOverrides.AUTH_PUBLIC_SIGNUP = publicSignup;
      envOverrides.MULTI_ORG = multiOrg;
    });

    it("needs the link value from the mail", async () => {
      const { id } = await invite(world.orgB);

      await expectRefused(await signUp(id));
      expect(await statusOf(id)).toBe("pending");
    });

    it("accepts the link value from the mail and joins with the invited role", async () => {
      const { id, linkValue } = await invite(world.orgB);

      const response = await signUp(linkValue);

      expect(response.status).toBe(200);
      expect(await membershipsOf("anna@example.com")).toEqual([
        { organizationId: world.orgB, role: "accountant" },
      ]);
      expect(await statusOf(id)).toBe("accepted");
      expect(await prisma.organization.count()).toBe(2);
    });
  },
);

describe("password sign-up checks the link value", () => {
  it("matches each proof to its own invitation", async () => {
    const first = await invite(world.orgA);
    const second = await invite(world.orgB);

    await expectRefused(
      await signUp(first.id + second.linkValue.slice(ID_LENGTH)),
    );
    await expectRefused(
      await signUp(second.id + first.linkValue.slice(ID_LENGTH)),
    );
    expect(await statusOf(first.id)).toBe("pending");
    expect(await statusOf(second.id)).toBe("pending");
  });

  it("matches the link value to the invited address", async () => {
    const { id, linkValue } = await invite(world.orgA);

    await expectRefused(await signUp(linkValue, "eve@example.com"));
    expect(await statusOf(id)).toBe("pending");
  });

  it("matches the link value to the invited address when both addresses have an invitation", async () => {
    const anna = await invite(world.orgA);
    const eve = await invite(world.orgB, "eve@example.com");

    await expectRefused(await signUp(anna.linkValue, "eve@example.com"));
    await expectRefused(
      await signUp(eve.id + anna.linkValue.slice(ID_LENGTH), "eve@example.com"),
    );
    expect(await statusOf(anna.id)).toBe("pending");
    expect(await statusOf(eve.id)).toBe("pending");
  });

  it.each([
    ["one character less", (value: string) => value.slice(0, -1)],
    ["one character more", (value: string) => `${value}A`],
    ["an empty proof", (value: string) => value.slice(0, ID_LENGTH + 1)],
    [
      "a dot instead of the underscore",
      (value: string) =>
        `${value.slice(0, ID_LENGTH)}.${value.slice(ID_LENGTH + 1)}`,
    ],
    [
      "43 other characters",
      (value: string) => `${value.slice(0, ID_LENGTH)}_${"A".repeat(43)}`,
    ],
  ])("refuses a link value with %s", async (_label, change) => {
    const { id, linkValue } = await invite(world.orgA);

    await expectRefused(await signUp(change(linkValue)));
    expect(await statusOf(id)).toBe("pending");
  });

  it.each([
    ["expired", { expiresAt: AN_HOUR_AGO }, "pending"],
    ["canceled", { status: "canceled" }, "canceled"],
    ["accepted", { status: "accepted" }, "accepted"],
  ])(
    "joins only through a pending invitation, not an %s one",
    async (_label, data, statusAfter) => {
      const { id, linkValue } = await invite(world.orgA);
      await prisma.invitation.update({ where: { id }, data });

      await expectRefused(await signUp(linkValue));
      expect(await statusOf(id)).toBe(statusAfter);
    },
  );
});

describe("password sign-up with the link value and the address in another letter case", () => {
  it("joins with the invited role", async () => {
    const { id, linkValue } = await invite(world.orgA);

    const response = await signUp(linkValue, "ANNA@Example.com");

    expect(response.status).toBe(200);
    expect(await membershipsOf("anna@example.com")).toEqual([
      { organizationId: world.orgA, role: "accountant" },
    ]);
    expect(await statusOf(id)).toBe("accepted");
  });

  it("accepts an upper-case id before the proof", async () => {
    const { id, linkValue } = await invite(world.orgA);

    const response = await signUp(
      id.toUpperCase() + linkValue.slice(ID_LENGTH),
    );

    expect(response.status).toBe(200);
    expect(await statusOf(id)).toBe("accepted");
  });
});

describe("the same link value used twice", () => {
  it("creates one account and one membership", async () => {
    const { linkValue } = await invite(world.orgA);

    await signUp(linkValue);
    const second = await signUp(linkValue);

    expect(second.status).toBe(403);
    expect(await second.json()).toMatchObject({ code: "INVITATION_INVALID" });
    expect(
      await prisma.user.count({ where: { email: "anna@example.com" } }),
    ).toBe(1);
    expect(await membershipsOf("anna@example.com")).toHaveLength(1);
  });
});

describe("social sign-up with an invitation", () => {
  it.each([
    ["the bare id", ({ id }: Invited) => ({ invitationId: id })],
    [
      "the link value",
      ({ linkValue }: Invited) => ({ invitationId: linkValue }),
    ],
    ["no hint", () => undefined],
  ])(
    "joins with %s when the provider confirmed the address",
    async (_label, hint) => {
      const invited = await invite(world.orgB);

      const { callback } = await signInThroughStub(auth.handler, {
        provider: "stub",
        body: { additionalData: hint(invited) },
      });

      expect(errorOf(callback)).toBeNull();
      expect(await membershipsOf("anna@example.com")).toEqual([
        { organizationId: world.orgB, role: "accountant" },
      ]);
      expect(await statusOf(invited.id)).toBe("accepted");
    },
  );

  it.each([
    ["the bare id", ({ id }: Invited) => id, "SIGNUP_DISABLED"],
    [
      "the proof of another invitation",
      ({ id }: Invited, other: Invited) =>
        id + other.linkValue.slice(ID_LENGTH),
      "SIGNUP_DISABLED",
    ],
    [
      "the link value",
      ({ linkValue }: Invited) => linkValue,
      "email_not_verified",
    ],
  ])(
    "needs an address confirmed by the provider, tried with %s",
    async (_label, hint, error) => {
      stubProfile.emailVerified = false;
      const other = await invite(world.orgA);
      const invited = await invite(world.orgB);

      const { callback } = await signInThroughStub(auth.handler, {
        provider: "stub",
        body: { additionalData: { invitationId: hint(invited, other) } },
      });

      expect(errorOf(callback)).toBe(error);
      expect(await prisma.user.count()).toBe(1);
      expect(await statusOf(invited.id)).toBe("pending");
    },
  );
});

describe("an invitation matches the exact address", () => {
  const ALMOST = [
    "ann_@example.com",
    "%@example.com",
    "ann%@example.com",
    "anna\\@example.com",
  ];

  it.each(ALMOST)(
    "a social sign-up as %s needs its own invitation, with and without a hint",
    async (email) => {
      const { id, linkValue } = await invite(world.orgB);
      stubProfile.email = email;

      for (const additionalData of [
        undefined,
        { invitationId: id },
        { invitationId: linkValue },
      ]) {
        const { callback } = await signInThroughStub(auth.handler, {
          provider: "stub",
          body: { additionalData },
        });
        expect(errorOf(callback)).toBe("SIGNUP_DISABLED");
      }
      expect(await prisma.user.count()).toBe(1);
      expect(await prisma.member.count()).toBe(2);
      expect(await statusOf(id)).toBe("pending");
    },
  );

  it("a public social sign-up joins the default organization when the invitation is for another address", async () => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    const { id } = await invite(world.orgB);
    stubProfile.email = "ann_@example.com";

    await signInThroughStub(auth.handler, {
      provider: "stub",
      body: { additionalData: { invitationId: id } },
    });

    expect(await membershipsOf("ann_@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(id)).toBe("pending");
  });

  it.each(ALMOST)(
    "the membership is resolved for the exact address, tried with %s",
    async (email) => {
      const { id } = await invite(world.orgB);

      await expect(
        resolveSignupMembership({
          multiOrg: false,
          invitationId: id,
          userName: "Ann",
          email,
        }),
      ).rejects.toMatchObject({ body: { code: "INVITATION_INVALID" } });
    },
  );
});

describe("an invited address with an underscore", () => {
  it("joins by password with the link value in another letter case", async () => {
    const { id, linkValue } = await invite(world.orgB, "ann_@example.com");

    const response = await signUp(linkValue, "ANN_@example.com");

    expect(response.status).toBe(200);
    expect(await membershipsOf("ann_@example.com")).toEqual([
      { organizationId: world.orgB, role: "accountant" },
    ]);
    expect(await statusOf(id)).toBe("accepted");
  });

  it("joins through a provider that confirmed it in another letter case", async () => {
    const { id } = await invite(world.orgB, "ann_@example.com");
    stubProfile.email = "ANN_@example.com";

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(errorOf(callback)).toBeNull();
    expect(await membershipsOf("ann_@example.com")).toEqual([
      { organizationId: world.orgB, role: "accountant" },
    ]);
    expect(await statusOf(id)).toBe("accepted");
  });
});
