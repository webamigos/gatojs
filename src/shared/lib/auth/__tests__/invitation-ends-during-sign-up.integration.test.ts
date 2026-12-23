import { AsyncLocalStorage } from "node:async_hooks";
import { serializeSignedCookie } from "better-call";
import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DomainEvent } from "@/shared/lib/events";

interface JoinInput {
  userId: string;
  organizationId: string;
  role: string;
  invitationId?: string;
}

interface AcceptedInvitation {
  id: string;
  organizationId: string;
}

const {
  AUTH_SETTINGS,
  envOverrides,
  stubProfile,
  events,
  handlerCalls,
  currentHeaders,
  meanwhile,
} = vi.hoisted(() => ({
  AUTH_SETTINGS: { auth: { magicLink: true } },
  envOverrides: {} as Record<string, unknown>,
  stubProfile: {
    id: "stub-account-1",
    email: "anna@example.com",
    name: "Anna",
    emailVerified: true,
  },
  events: [] as string[],
  handlerCalls: [] as unknown[],
  currentHeaders: { value: new Headers() },
  meanwhile: {
    beforeJoin: (async () => undefined) as (input: JoinInput) => Promise<void>,
    beforeAccept: (async () => undefined) as (
      invitation: AcceptedInvitation,
    ) => Promise<void>,
    inHandler: async (): Promise<void> => undefined,
  },
}));

vi.mock("@/gato.config", () => ({
  default: { ...AUTH_SETTINGS, security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => currentHeaders.value),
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
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock(
  "@/features/organizations/services/commands/member-commands",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/features/organizations/services/commands/member-commands")
      >();
    return {
      ...original,
      joinOrganizationCommand: async (input: JoinInput) => {
        await meanwhile.beforeJoin(input);
        return original.joinOrganizationCommand(input);
      },
    };
  },
);
vi.mock("@/shared/lib/auth/invitation-role", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/shared/lib/auth/invitation-role")>();
  return {
    ...original,
    joinUndeclaredInvitationRoleAsMember: async (
      accepted: Parameters<
        typeof original.joinUndeclaredInvitationRoleAsMember
      >[0],
    ) => {
      await original.joinUndeclaredInvitationRoleAsMember(accepted);
      await meanwhile.beforeAccept(accepted.invitation);
    },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  const recorded = (name: string) => ({
    id: `probe.${name}`,
    run: (event: DomainEvent) => {
      events.push(event.name);
    },
  });
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    signupFieldDefinitions: [],
    signupHandlers: [
      {
        module: "probe",
        value: async (input: unknown) => {
          handlerCalls.push(input);
          await meanwhile.inHandler();
        },
      },
    ],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    gatoConfig: AUTH_SETTINGS,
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
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "auth.signed-up": recorded("auth.signed-up"),
          "users.invited": recorded("users.invited"),
          "users.invitation-accepted": recorded("users.invitation-accepted"),
          "organizations.member-added": recorded("organizations.member-added"),
        },
      },
    ],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import "@/shared/lib/audit";
import { acceptInvitationCommand } from "@/features/organizations/services/commands/accept-invitation-command";
import { inviteUserCommand } from "@/features/users/services/commands/invite-user-command";
import { auth } from "@/shared/lib/auth";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { withInviteSignup } from "@/shared/lib/auth/invite-signup-scope";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";

const ORIGIN = "http://localhost:3000";
const ANNA = "anna@example.com";
const PASSWORD = "password-123456";
const asSeparateRequest = AsyncLocalStorage.snapshot();

let world: { orgA: string; orgB: string; ownerId: string; ownerCookie: string };
let usersAtJoin: string[][];

function post(path: string, body: unknown, cookie = ""): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        cookie,
      },
      body: JSON.stringify(body),
    }),
  );
}

function signUp(invitationId?: string): Promise<Response> {
  return post("/sign-up/email", {
    name: "Anna",
    email: ANNA,
    password: PASSWORD,
    invitationId,
  });
}

async function cookieOf(
  userId: string,
  activeOrganizationId: string,
): Promise<string> {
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
  return signed.split(";")[0] ?? "";
}

async function inviteAnna(
  organizationId = world.orgB,
): Promise<{ id: string; linkValue: string }> {
  const { id } = await createInvitation({
    organizationId,
    inviterId: world.ownerId,
    email: ANNA,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return { id, linkValue: createInvitationLinkValue({ id, email: ANNA }) };
}

async function statusOf(id: string): Promise<string> {
  const { status } = await prisma.invitation.findUniqueOrThrow({
    where: { id },
    select: { status: true },
  });
  return status;
}

async function emailsOfUsers(): Promise<string[]> {
  const users = await prisma.user.findMany({
    select: { email: true },
    orderBy: { email: "asc" },
  });
  return users.map(({ email }) => email);
}

async function cancel(invitation: AcceptedInvitation): Promise<void> {
  await prisma.invitation.update({
    where: {
      id: invitation.id,
      organizationId: invitation.organizationId,
      status: "pending",
    },
    data: { status: "canceled" },
  });
}

function cancelBeforeTheJoin(): void {
  meanwhile.beforeJoin = async ({ invitationId, organizationId }) => {
    usersAtJoin.push(await emailsOfUsers());
    await cancel({ id: invitationId ?? "", organizationId });
  };
}

async function expectNothingLeft(): Promise<void> {
  expect(usersAtJoin).toEqual([[ANNA, "owner@example.com"]]);
  expect(await emailsOfUsers()).toEqual(["owner@example.com"]);
  expect(await prisma.account.count()).toBe(0);
  expect(await prisma.session.findMany({ select: { userId: true } })).toEqual([
    { userId: world.ownerId },
  ]);
  expect(await prisma.member.findMany({ select: { userId: true } })).toEqual([
    { userId: world.ownerId },
    { userId: world.ownerId },
  ]);
  expect(await prisma.organization.count()).toBe(2);
  expect(events).toEqual([]);
  expect(handlerCalls).toEqual([]);
}

function landingOf(response: Response | null): URL {
  return new URL(response?.headers.get("location") ?? "", ORIGIN);
}

beforeEach(async () => {
  envOverrides.AUTH_PUBLIC_SIGNUP = false;
  envOverrides.MULTI_ORG = false;
  meanwhile.beforeJoin = async () => undefined;
  meanwhile.beforeAccept = async () => undefined;
  meanwhile.inHandler = async () => undefined;
  usersAtJoin = [];
  currentHeaders.value = new Headers();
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
  world = {
    orgA: orgA.id,
    orgB: orgB.id,
    ownerId: owner.id,
    ownerCookie: await cookieOf(owner.id, orgB.id),
  };
  events.length = 0;
  handlerCalls.length = 0;
  mailCapture.clear();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe.each([
  { publicSignup: false, multiOrg: false },
  { publicSignup: true, multiOrg: true },
])(
  "a password sign-up with an invitation that is no longer pending, AUTH_PUBLIC_SIGNUP=$publicSignup, MULTI_ORG=$multiOrg",
  ({ publicSignup, multiOrg }) => {
    beforeEach(() => {
      envOverrides.AUTH_PUBLIC_SIGNUP = publicSignup;
      envOverrides.MULTI_ORG = multiOrg;
    });

    it("answers INVITATION_INVALID and undoes the whole sign-up", async () => {
      const { id, linkValue } = await inviteAnna();
      cancelBeforeTheJoin();

      const response = await signUp(linkValue);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: "INVITATION_INVALID",
      });
      expect(response.headers.getSetCookie().join()).not.toContain(
        "session_token",
      );
      await expectNothingLeft();
      expect(await statusOf(id)).toBe("canceled");
    });

    it("answers a later sign-in with 401", async () => {
      const { linkValue } = await inviteAnna();
      cancelBeforeTheJoin();
      await signUp(linkValue);

      const response = await post("/sign-in/email", {
        email: ANNA,
        password: PASSWORD,
      });

      expect(usersAtJoin).toHaveLength(1);
      expect(response.status).toBe(401);
      expect(await prisma.session.count()).toBe(1);
    });
  },
);

describe("a password sign-up after an ended invitation", () => {
  it("joins with a new invitation", async () => {
    const first = await inviteAnna();
    cancelBeforeTheJoin();
    await signUp(first.linkValue);
    meanwhile.beforeJoin = async () => undefined;
    const second = await inviteAnna();

    const response = await signUp(second.linkValue);

    expect(response.status).toBe(200);
    expect(await statusOf(first.id)).toBe("canceled");
    expect(await statusOf(second.id)).toBe("accepted");
    expect(
      await prisma.member.findMany({
        where: { user: { email: ANNA } },
        select: { organizationId: true, role: true },
      }),
    ).toEqual([{ organizationId: world.orgB, role: "member" }]);
  });
});

async function signIn(): Promise<{ status: number; cookie: string }> {
  const response = await post("/sign-in/email", {
    email: ANNA,
    password: PASSWORD,
  });
  const cookie = response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .join("; ");
  return { status: response.status, cookie };
}

function signInAndAccept(linkValue: string): Promise<number[]> {
  return asSeparateRequest(async () => {
    const signedIn = await signIn();
    const accepted = await post(
      "/organization/accept-invitation",
      { invitationId: linkValue },
      signedIn.cookie,
    );
    return [signedIn.status, accepted.status];
  });
}

describe("a person who already joined another organization", () => {
  it("keeps the account and the other membership and can sign in", async () => {
    const first = await inviteAnna(world.orgB);
    const second = await inviteAnna(world.orgA);
    const meanwhileStatuses: number[] = [];
    meanwhile.beforeJoin = async ({ organizationId }) => {
      meanwhileStatuses.push(...(await signInAndAccept(second.linkValue)));
      await cancel({ id: first.id, organizationId });
    };

    const response = await signUp(first.linkValue);

    expect(meanwhileStatuses).toEqual([200, 200]);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "INVITATION_INVALID" });
    expect(await statusOf(first.id)).toBe("canceled");
    expect(await statusOf(second.id)).toBe("accepted");
    expect(events).not.toContain("auth.signed-up");
    expect(handlerCalls).toEqual([]);
    expect(await emailsOfUsers()).toEqual([ANNA, "owner@example.com"]);
    expect(
      await prisma.account.findMany({
        select: { providerId: true, user: { select: { email: true } } },
      }),
    ).toEqual([{ providerId: "credential", user: { email: ANNA } }]);
    expect(
      await prisma.member.findMany({
        where: { user: { email: ANNA } },
        select: { organizationId: true, role: true },
      }),
    ).toEqual([{ organizationId: world.orgA, role: "member" }]);
    const signIn = await post("/sign-in/email", {
      email: ANNA,
      password: PASSWORD,
    });
    expect(signIn.status).toBe(200);
  });
});

describe("a failed sign-up handler of a person who joined another organization", () => {
  it("undoes only this sign-up and keeps the account and the other membership", async () => {
    const first = await inviteAnna(world.orgB);
    const second = await inviteAnna(world.orgA);
    const seenInHandler: unknown[] = [];
    meanwhile.inHandler = async () => {
      seenInHandler.push(await statusOf(first.id));
      seenInHandler.push(...(await signInAndAccept(second.linkValue)));
      throw new Error("handler down");
    };

    const response = await signUp(first.linkValue);

    expect(seenInHandler).toEqual(["accepted", 200, 200]);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_HANDLER_FAILED",
    });
    expect(events).not.toContain("auth.signed-up");
    expect(await statusOf(first.id)).toBe("pending");
    expect(await statusOf(second.id)).toBe("accepted");
    expect(await emailsOfUsers()).toEqual([ANNA, "owner@example.com"]);
    expect(
      await prisma.account.findMany({
        select: { providerId: true, user: { select: { email: true } } },
      }),
    ).toEqual([{ providerId: "credential", user: { email: ANNA } }]);
    expect(
      await prisma.member.findMany({
        where: { user: { email: ANNA } },
        select: { organizationId: true, role: true },
      }),
    ).toEqual([{ organizationId: world.orgA, role: "member" }]);
    expect(await prisma.member.count()).toBe(3);
    const signIn = await post("/sign-in/email", {
      email: ANNA,
      password: PASSWORD,
    });
    expect(signIn.status).toBe(200);
  });

  it("getOrgContext follows the current memberships", async () => {
    const first = await inviteAnna(world.orgB);
    const second = await inviteAnna(world.orgA);
    let organizationInHandler = "";
    let cookie = "";
    meanwhile.inHandler = async () => {
      await asSeparateRequest(async () => {
        ({ cookie } = await signIn());
        currentHeaders.value = new Headers({ cookie });
        ({ organizationId: organizationInHandler } = await getOrgContext());
      });
      await signInAndAccept(second.linkValue);
      throw new Error("handler down");
    };

    await signUp(first.linkValue);

    expect(organizationInHandler).toBe(world.orgB);
    expect(
      await prisma.session.count({
        where: { user: { email: ANNA }, activeOrganizationId: world.orgB },
      }),
    ).toBe(1);
    await expect(getOrgContext()).rejects.toMatchObject({
      name: "NoOrganizationError",
    });
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/auth/organization/get-full-organization`, {
        headers: { cookie },
      }),
    );
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("Org B");
  });
});

describe("a failed sign-up handler with a canceled invitation", () => {
  it("removes the user and keeps the invitation canceled", async () => {
    const { id, linkValue } = await inviteAnna();
    const seenInHandler: unknown[] = [];
    meanwhile.inHandler = async () => {
      seenInHandler.push(await statusOf(id));
      await asSeparateRequest(async () => {
        const canceled = await post(
          "/organization/cancel-invitation",
          { invitationId: id },
          world.ownerCookie,
        );
        seenInHandler.push(canceled.status);
      });
      seenInHandler.push(await statusOf(id));
      throw new Error("handler down");
    };

    const response = await signUp(linkValue);

    expect(seenInHandler).toEqual(["accepted", 200, "canceled"]);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_HANDLER_FAILED",
    });
    expect(await emailsOfUsers()).toEqual(["owner@example.com"]);
    expect(await prisma.account.count()).toBe(0);
    expect(await prisma.member.count()).toBe(2);
    expect(events).not.toContain("auth.signed-up");
    expect(await statusOf(id)).toBe("canceled");

    meanwhile.inHandler = async () => undefined;
    const second = await signUp(linkValue);

    expect(second.status).toBe(403);
    expect(await second.json()).toMatchObject({ code: "INVITATION_INVALID" });
    expect(await emailsOfUsers()).toEqual(["owner@example.com"]);
    expect(await statusOf(id)).toBe("canceled");
  });
});

describe("a social sign-up with an invitation that is no longer pending", () => {
  it.each([
    ["the link value", (value: string) => ({ invitationId: value })],
    ["no hint", () => undefined],
  ])(
    "redirects with INVITATION_INVALID and undoes the whole sign-up, with %s",
    async (_label, hint) => {
      const { id, linkValue } = await inviteAnna();
      cancelBeforeTheJoin();

      const { callback } = await signInThroughStub(auth.handler, {
        provider: "stub",
        body: { additionalData: hint(linkValue) },
      });

      expect(callback?.status).toBe(302);
      expect(landingOf(callback).pathname).toBe("/sign-in");
      expect(landingOf(callback).searchParams.get("error")).toBe(
        "INVITATION_INVALID",
      );
      expect(callback?.headers.getSetCookie().join()).not.toContain(
        "session_token",
      );
      await expectNothingLeft();
      expect(await statusOf(id)).toBe("canceled");
    },
  );
});

describe("an account made by an administrator with an invitation that is no longer pending", () => {
  it("answers INVITATION_INVALID inside the invite scope and undoes the whole sign-up", async () => {
    const { id } = await inviteAnna();
    cancelBeforeTheJoin();

    await expect(
      withInviteSignup(() =>
        auth.api.signUpEmail({
          body: {
            name: "Anna",
            email: ANNA,
            password: PASSWORD,
            invitationId: id,
          } as { name: string; email: string; password: string },
        }),
      ),
    ).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "INVITATION_INVALID" },
    });

    await expectNothingLeft();
    expect(await statusOf(id)).toBe("canceled");
  });

  it("fails the invite command, undoes the whole sign-up and sends no welcome mail", async () => {
    currentHeaders.value = new Headers({ cookie: world.ownerCookie });
    cancelBeforeTheJoin();

    const result = await inviteUserCommand({
      name: "Anna",
      email: ANNA,
      role: "member",
    });

    expect(result.success).toBe(false);
    await expectNothingLeft();
    expect(
      await prisma.invitation.count({
        where: { status: { in: ["pending", "accepted"] } },
      }),
    ).toBe(0);
    expect(mailCapture.sent).toEqual([]);
  });
});

describe("a magic-link sign-up with an invitation that is no longer pending", () => {
  it("lands on the error page with INVITATION_INVALID and undoes the whole sign-up", async () => {
    const { id } = await inviteAnna();
    await post("/sign-in/magic-link", {
      email: ANNA,
      callbackURL: "/settings",
    });
    await vi.waitFor(() => expect(mailCapture.sent).toHaveLength(1), {
      timeout: 4000,
    });
    const { signInUrl } = mailCapture.sent[0]?.props as { signInUrl: string };
    const token = new URL(signInUrl).searchParams.get("token") ?? "";
    cancelBeforeTheJoin();

    const response = await auth.handler(
      new Request(
        `${ORIGIN}/api/auth/magic-link/verify?token=${token}&callbackURL=%2Fsettings&newUserCallbackURL=%2Fdashboard&errorCallbackURL=%2Fsign-in%3Fmethod%3Dmagic-link`,
        { headers: { cookie: "NEXT_LOCALE=en" } },
      ),
    );

    expect(response.status).toBe(302);
    const landing = landingOf(response);
    expect(landing.origin + landing.pathname).toBe(
      "http://localhost:3000/sign-in",
    );
    expect(landing.searchParams.get("error")).toBe("INVITATION_INVALID");
    expect(response.headers.getSetCookie().join()).not.toContain(
      "session_token",
    );
    await expectNothingLeft();
    expect(await statusOf(id)).toBe("canceled");
  });
});

describe("a person with an account who accepts an invitation that is no longer pending", () => {
  let annaId: string;
  let annaCookie: string;

  function storedData() {
    return Promise.all([
      prisma.user.findMany({ orderBy: { email: "asc" } }),
      prisma.account.findMany(),
      prisma.session.findMany({
        select: {
          id: true,
          token: true,
          userId: true,
          activeOrganizationId: true,
        },
        orderBy: { token: "asc" },
      }),
      prisma.member.findMany({ orderBy: { id: "asc" } }),
    ]);
  }

  beforeEach(async () => {
    const anna = await createUser({ email: ANNA });
    annaId = anna.id;
    await prisma.account.create({
      data: {
        userId: anna.id,
        accountId: anna.id,
        providerId: "credential",
        password: await hashPassword(PASSWORD),
      },
    });
    await prisma.member.create({
      data: { userId: anna.id, organizationId: world.orgA, role: "admin" },
    });
    await createSession({
      userId: anna.id,
      activeOrganizationId: world.orgA,
    });
    annaCookie = await cookieOf(anna.id, world.orgA);
    meanwhile.beforeAccept = async (invitation) => {
      usersAtJoin.push(await emailsOfUsers());
      await cancel(invitation);
    };
  });

  async function expectAccountUntouched(
    before: Awaited<ReturnType<typeof storedData>>,
    invitationId: string,
  ): Promise<void> {
    expect(usersAtJoin).toEqual([[ANNA, "owner@example.com"]]);
    expect(await storedData()).toEqual(before);
    expect(
      await prisma.member.findMany({
        where: { userId: annaId },
        select: { organizationId: true, role: true },
      }),
    ).toEqual([{ organizationId: world.orgA, role: "admin" }]);
    expect(await prisma.session.count({ where: { userId: annaId } })).toBe(2);
    expect(await prisma.account.count({ where: { userId: annaId } })).toBe(1);
    expect(await statusOf(invitationId)).toBe("canceled");
    expect(events).toEqual([]);
  }

  it("keeps the account, sessions and other memberships over HTTP", async () => {
    const { id, linkValue } = await inviteAnna();
    const before = await storedData();

    const response = await post(
      "/organization/accept-invitation",
      { invitationId: linkValue },
      annaCookie,
    );

    expect(response.status).toBe(400);
    await expectAccountUntouched(before, id);
  });

  it("keeps the account, sessions and other memberships in the accept command", async () => {
    const { id, linkValue } = await inviteAnna();
    const before = await storedData();
    currentHeaders.value = new Headers({ cookie: annaCookie });

    const result = await acceptInvitationCommand({ invitationId: linkValue });

    expect(result.success).toBe(false);
    await expectAccountUntouched(before, id);
  });

  it("keeps the account when they sign up again with the link", async () => {
    const { linkValue } = await inviteAnna();
    const before = await storedData();
    cancelBeforeTheJoin();

    await signUp(linkValue);

    expect(await storedData()).toEqual(before);
    expect(events).toEqual([]);
  });
});

describe("a sign-up without an invitation whose join fails in the database", () => {
  it("fails with a server error and keeps every user", async () => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    meanwhile.beforeJoin = async ({ organizationId }) => {
      usersAtJoin.push(await emailsOfUsers());
      await prisma.organization.delete({ where: { id: organizationId } });
    };

    const response = await signUp();

    expect(usersAtJoin).toEqual([[ANNA, "owner@example.com"]]);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("INVITATION_INVALID");
    expect(await emailsOfUsers()).toEqual([ANNA, "owner@example.com"]);
    expect(await prisma.member.findMany({ select: { userId: true } })).toEqual([
      { userId: world.ownerId },
    ]);
    expect(events).toEqual([]);
  });
});
