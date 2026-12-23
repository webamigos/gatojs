import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { runWithEndpointContext } from "@better-auth/core/context";
import type { DomainEvent } from "@/shared/lib/events";
import type { SignupHandlerInput } from "@/shared/lib/auth/signup-handlers";

const { envOverrides, stubProfile, extraCalls, signedUp } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  stubProfile: {
    id: "stub-account-1",
    email: "social@example.com",
    name: "Social",
    emailVerified: true,
  },
  extraCalls: [] as SignupHandlerInput[],
  signedUp: [] as DomainEvent[],
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  const { signupFields } = await import("@/test/fixtures/signup-module/signup");
  const { signupHandler } =
    await import("@/test/fixtures/signup-module/signup.server");
  const { defineSignupFields } =
    await import("@/shared/lib/modules/signup-fields");
  const { defineSignupHandler } =
    await import("@/shared/lib/auth/signup-handlers");
  type Plugin = ReturnType<typeof stubSocialProvider>;
  type Context = Parameters<NonNullable<Plugin["init"]>>[0];
  const closedStub = (): Plugin => {
    const plugin = stubSocialProvider({
      id: "stub-closed",
      profile: stubProfile,
    });
    return {
      ...plugin,
      id: "closed-stub-stub-closed",
      init(context: Context) {
        const returned = plugin.init?.(context);
        const provider = context.socialProviders.find(
          (candidate) => candidate.id === "stub-closed",
        );
        if (provider) {
          (
            provider as unknown as Record<string, unknown>
          ).disableImplicitSignUp = true;
        }
        return returned;
      },
    } as Plugin;
  };
  const extraFields = defineSignupFields([
    {
      id: "extra.size",
      kind: "select",
      label: "extra.size-label",
      required: false,
      options: [
        { value: "s", label: "extra.size-s" },
        { value: "m", label: "extra.size-m" },
      ],
    },
  ]);
  const extraHandler = defineSignupHandler(async (input) => {
    extraCalls.push(input);
  });
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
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
    authPlugins: [
      stubSocialProvider({ id: "stub", profile: stubProfile }),
      closedStub(),
    ],
    auditSinks: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "auth.signed-up": {
            id: "probe.signed-up",
            run: (event: DomainEvent) => {
              signedUp.push(event);
            },
          },
        },
      },
    ],
    signupFieldDefinitions: [
      { module: "fixture", value: signupFields },
      { module: "extra", value: extraFields },
    ],
    signupHandlers: [
      { module: "fixture", value: signupHandler },
      { module: "extra", value: extraHandler },
    ],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { withInviteSignup } from "@/shared/lib/auth/invite-signup-scope";
import { prisma } from "@/shared/lib/prisma";
import { signupFields as fixtureFields } from "@/test/fixtures/signup-module/signup";
import { fixtureSignupRecorder } from "@/test/fixtures/signup-module/signup.server";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "Haslo-testowe-123!";
const INV_A = "11111111-1111-4111-8111-111111111111";
const VALID = { "fixture.company": "Acme", "fixture.terms": 2 };

let world: { ownerId: string; orgA: string };
let logs: LogCapture | null = null;

function cookiesOf(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "");
}

function post(path: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function signUp(input: {
  email?: string;
  signupFields?: unknown;
  invitationId?: string;
}): Promise<Response> {
  const { email = "ada@example.com", ...rest } = input;
  return post("/sign-up/email", {
    name: "Ada",
    email,
    password: PASSWORD,
    ...rest,
  });
}

async function startSocial(
  provider: string,
  body: Record<string, unknown>,
): Promise<{ start: Response; url: string | undefined }> {
  const start = await post("/sign-in/social", {
    provider,
    callbackURL: "/dashboard",
    disableRedirect: true,
    ...body,
  });
  const parsed = (await start.clone().json()) as { url?: string };
  return { start, url: parsed.url };
}

function finishSocial(
  provider: string,
  started: { start: Response; url: string | undefined },
): Promise<Response> {
  const state = new URL(started.url ?? "").searchParams.get("state") ?? "";
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/callback/${provider}?code=stub-code&state=${encodeURIComponent(state)}`,
      {
        method: "GET",
        headers: { cookie: cookiesOf(started.start).join("; ") },
      },
    ),
  );
}

function errorOf(response: Response): string | null {
  const location = response.headers.get("location") ?? "";
  return new URL(location, ORIGIN).searchParams.get("error");
}

async function userIdOf(email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { email },
    select: { id: true },
  });
  return user.id;
}

async function organizationOf(userId: string): Promise<string> {
  const member = await prisma.member.findFirstOrThrow({
    where: { userId },
    select: { organizationId: true },
  });
  return member.organizationId;
}

async function invite(email: string): Promise<void> {
  await prisma.invitation.create({
    data: {
      id: INV_A,
      organizationId: world.orgA,
      inviterId: world.ownerId,
      email,
      role: "member",
      status: "pending",
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });
}

async function seedSettledInvitations(): Promise<{
  acceptedSameOrg: string;
  canceledOtherOrg: string;
}> {
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: world.ownerId, role: "owner" }],
  });
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const accepted = await createInvitation({
    organizationId: world.orgA,
    inviterId: world.ownerId,
    email: "taken@example.com",
    status: "accepted",
    expiresAt,
  });
  const canceled = await createInvitation({
    organizationId: orgB.id,
    inviterId: world.ownerId,
    email: "dropped@example.com",
    status: "canceled",
    expiresAt,
  });
  return { acceptedSameOrg: accepted.id, canceledOtherOrg: canceled.id };
}

async function invitationStatus(id: string): Promise<string> {
  const invitation = await prisma.invitation.findUniqueOrThrow({
    where: { id },
    select: { status: true },
  });
  return invitation.status;
}

function failFixtureHandler(): void {
  fixtureSignupRecorder.onCall = async () => {
    throw new Error("boom");
  };
}

function fixtureTerms() {
  const terms = fixtureFields.find((field) => field.id === "fixture.terms");
  if (!terms?.consent) {
    throw new Error("fixture.terms is missing from the fixture module");
  }
  return terms.consent as { href: string; version: number };
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = true;
  envOverrides.MULTI_ORG = true;
  Object.assign(stubProfile, {
    id: "stub-account-1",
    email: "social@example.com",
    name: "Social",
    emailVerified: true,
  });
  fixtureSignupRecorder.calls.length = 0;
  fixtureSignupRecorder.onCall = null;
  extraCalls.length = 0;
  signedUp.length = 0;
  fixtureTerms().version = 2;
  mailCapture.clear();
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  world = { ownerId: owner.id, orgA: orgA.id };
});

afterEach(() => {
  logs?.restore();
  logs = null;
  fixtureTerms().version = 2;
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("password sign-up with sign-up fields (public, MULTI_ORG)", () => {
  it("valid fields → 200 and the fixture handler gets its values, the new organization and the password method", async () => {
    const response = await signUp({
      signupFields: { ...VALID, "extra.size": "m" },
    });

    expect(response.status).toBe(200);
    const userId = await userIdOf("ada@example.com");
    const organizationId = await organizationOf(userId);
    expect(organizationId).not.toBe(world.orgA);
    expect(fixtureSignupRecorder.calls).toEqual([
      {
        userId,
        organizationId,
        values: { "fixture.company": "Acme", "fixture.terms": 2 },
        method: { kind: "password" },
        invitationId: null,
      },
    ]);
  });

  it("the second module's handler gets only its own field", async () => {
    await signUp({ signupFields: { ...VALID, "extra.size": "m" } });

    expect(extraCalls).toHaveLength(1);
    expect(extraCalls[0]?.values).toEqual({ "extra.size": "m" });
  });

  it("without fixture.terms → 400 SIGNUP_FIELD_INVALID for fixture.terms and no user row", async () => {
    const response = await signUp({
      signupFields: { "fixture.company": "Acme" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      message: "Invalid sign-up field",
      fieldId: "fixture.terms",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
    expect(fixtureSignupRecorder.calls).toEqual([]);
  });

  it("with fixture.terms 1 → 400 SIGNUP_CONSENT_OUTDATED for fixture.terms and no user row", async () => {
    const response = await signUp({
      signupFields: { ...VALID, "fixture.terms": 1 },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_CONSENT_OUTDATED",
      fieldId: "fixture.terms",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
  });

  it("with fixture.terms true (a boolean consent) → 400 SIGNUP_FIELD_INVALID and no user row", async () => {
    const response = await signUp({
      signupFields: { ...VALID, "fixture.terms": true },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "fixture.terms",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
  });

  it("a replaced form that sends no signupFields at all → 400 SIGNUP_FIELD_INVALID and no user row", async () => {
    const response = await signUp({});

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
    expect(fixtureSignupRecorder.calls).toEqual([]);
  });

  it("an unknown field id → 400 SIGNUP_FIELD_INVALID naming it and no user row", async () => {
    const response = await signUp({
      signupFields: { ...VALID, "fixture.role": "admin" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "fixture.role",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
  });

  it("a number in the text field → 400 SIGNUP_FIELD_INVALID for fixture.company", async () => {
    const response = await signUp({
      signupFields: { ...VALID, "fixture.company": 42 },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "fixture.company",
    });
  });

  it("a 201-character company → 400 SIGNUP_FIELD_INVALID for fixture.company", async () => {
    const response = await signUp({
      signupFields: { ...VALID, "fixture.company": "x".repeat(201) },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "fixture.company",
    });
  });

  it("the handler runs after the membership is applied", async () => {
    let memberDuringHandler: unknown = "not called";
    fixtureSignupRecorder.onCall = async ({ userId }) => {
      memberDuringHandler = await prisma.member.findFirst({
        where: { userId },
      });
    };

    await signUp({ signupFields: VALID });

    expect(memberDuringHandler).not.toBe("not called");
    expect(memberDuringHandler).not.toBeNull();
  });

  it("a throwing handler fails the sign-up with SIGNUP_HANDLER_FAILED, leaves no user and no new organization, skips the later handler and emits no auth.signed-up", async () => {
    logs = captureLogs();
    fixtureSignupRecorder.onCall = async () => {
      throw new Error("boom");
    };
    const organizationsBefore = await prisma.organization.count();

    const response = await signUp({
      signupFields: { ...VALID, "extra.size": "m" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_HANDLER_FAILED",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
    expect(await prisma.organization.count()).toBe(organizationsBefore);
    expect(
      await prisma.member.count({
        where: { user: { email: "ada@example.com" } },
      }),
    ).toBe(0);
    expect(
      await prisma.account.count({
        where: { user: { email: "ada@example.com" } },
      }),
    ).toBe(0);
    expect(extraCalls).toEqual([]);
    expect(signedUp).toEqual([]);
    const failures = logs.records.filter(
      (record) =>
        record.level === "error" && record.attributes.module === "fixture",
    );
    expect(failures).toHaveLength(1);
    expect(JSON.stringify(logs.records)).not.toContain("Acme");
  });

  it("a throwing handler on an organization-creating sign-up leaves every existing invitation status unchanged", async () => {
    const settled = await seedSettledInvitations();
    failFixtureHandler();

    const response = await signUp({ signupFields: VALID });

    expect(await response.json()).toMatchObject({
      code: "SIGNUP_HANDLER_FAILED",
    });
    expect(await invitationStatus(settled.acceptedSameOrg)).toBe("accepted");
    expect(await invitationStatus(settled.canceledOtherOrg)).toBe("canceled");
    expect(
      await prisma.invitation.count({ where: { status: "pending" } }),
    ).toBe(0);
  });

  it("the address of a failed sign-up can sign up again once the handler works", async () => {
    fixtureSignupRecorder.onCall = async () => {
      throw new Error("boom");
    };
    await signUp({ signupFields: VALID });
    fixtureSignupRecorder.onCall = null;

    const response = await signUp({ signupFields: VALID });

    expect(response.status).toBe(200);
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(1);
    expect(await prisma.organization.count()).toBe(2);
  });

  it("all handlers succeeding keeps the user, the membership and both handler calls", async () => {
    const response = await signUp({
      signupFields: { ...VALID, "extra.size": "m" },
    });

    expect(response.status).toBe(200);
    const userId = await userIdOf("ada@example.com");
    expect(await prisma.member.count({ where: { userId } })).toBe(1);
    expect(fixtureSignupRecorder.calls).toHaveLength(1);
    expect(extraCalls).toHaveLength(1);
    expect(signedUp.map((event) => event.payload)).toEqual([
      { userId, email: "ada@example.com" },
    ]);
  });
});

describe("sign-up fields on an invite-only app", () => {
  beforeEach(() => {
    envOverrides.AUTH_PUBLIC_SIGNUP = false;
    envOverrides.MULTI_ORG = false;
  });

  it("an admin invite inside withInviteSignup creates the user without fields and runs no handler", async () => {
    await invite("invited@example.com");

    await withInviteSignup(() =>
      auth.api.signUpEmail({
        body: {
          name: "Invited",
          email: "invited@example.com",
          password: PASSWORD,
          invitationId: INV_A,
        } as { name: string; email: string; password: string },
      }),
    );

    const userId = await userIdOf("invited@example.com");
    expect(await organizationOf(userId)).toBe(world.orgA);
    expect(fixtureSignupRecorder.calls).toEqual([]);
    expect(extraCalls).toEqual([]);
  });

  it("an invitation sign-up still requires the fields", async () => {
    await invite("ada@example.com");

    const response = await signUp({
      invitationId: createInvitationLinkValue({
        id: INV_A,
        email: "ada@example.com",
      }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
  });

  it("an invitation sign-up with the fields hands the invitation id to the handler", async () => {
    await invite("ada@example.com");

    const response = await signUp({
      invitationId: createInvitationLinkValue({
        id: INV_A,
        email: "ada@example.com",
      }),
      signupFields: VALID,
    });

    expect(response.status).toBe(200);
    const userId = await userIdOf("ada@example.com");
    expect(fixtureSignupRecorder.calls).toEqual([
      {
        userId,
        organizationId: world.orgA,
        values: { "fixture.company": "Acme", "fixture.terms": 2 },
        method: { kind: "password" },
        invitationId: INV_A,
      },
    ]);
  });

  it("an invitation sign-up whose handler throws leaves no user, sets the invitation back to pending and keeps the member count", async () => {
    await invite("ada@example.com");
    fixtureSignupRecorder.onCall = async () => {
      throw new Error("boom");
    };
    const membersBefore = await prisma.member.count({
      where: { organizationId: world.orgA },
    });

    const response = await signUp({
      invitationId: createInvitationLinkValue({
        id: INV_A,
        email: "ada@example.com",
      }),
      signupFields: VALID,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_HANDLER_FAILED",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: INV_A },
        select: { status: true },
      }),
    ).toEqual({ status: "pending" });
    expect(
      await prisma.member.count({ where: { organizationId: world.orgA } }),
    ).toBe(membersBefore);
    expect(await prisma.organization.count()).toBe(1);
    expect(signedUp).toEqual([]);
  });

  it("an invitation sign-up whose handler throws resets only the consumed invitation to pending", async () => {
    const settled = await seedSettledInvitations();
    await invite("ada@example.com");
    failFixtureHandler();

    const response = await signUp({
      invitationId: createInvitationLinkValue({
        id: INV_A,
        email: "ada@example.com",
      }),
      signupFields: VALID,
    });

    expect(await response.json()).toMatchObject({
      code: "SIGNUP_HANDLER_FAILED",
    });
    expect(await invitationStatus(INV_A)).toBe("pending");
    expect(await invitationStatus(settled.acceptedSameOrg)).toBe("accepted");
    expect(await invitationStatus(settled.canceledOtherOrg)).toBe("canceled");
    expect(
      await prisma.invitation.count({ where: { status: "pending" } }),
    ).toBe(1);
  });

  it("a social invitation sign-up whose handler throws lands with SIGNUP_HANDLER_FAILED, leaves no user and keeps the invitation pending", async () => {
    await invite("social@example.com");
    fixtureSignupRecorder.onCall = async () => {
      throw new Error("boom");
    };

    const started = await startSocial("stub", {
      requestSignUp: true,
      additionalData: { invitationId: INV_A, signupFields: VALID },
    });
    const callback = await finishSocial("stub", started);

    expect(errorOf(callback)).toBe("SIGNUP_HANDLER_FAILED");
    expect(
      await prisma.user.count({ where: { email: "social@example.com" } }),
    ).toBe(0);
    expect(await prisma.account.count({ where: { providerId: "stub" } })).toBe(
      0,
    );
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: INV_A },
        select: { status: true },
      }),
    ).toEqual({ status: "pending" });
  });

  it("valid fields do not open the gate: an uninvited address is refused with SIGNUP_DISABLED and no handler runs", async () => {
    const response = await signUp({ signupFields: VALID });

    expect(await response.json()).toMatchObject({ code: "SIGNUP_DISABLED" });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
    expect(fixtureSignupRecorder.calls).toEqual([]);
  });

  it("a social sign-up from the invitation sign-up page hands the invitation id and the values to the handler", async () => {
    await invite("social@example.com");

    const started = await startSocial("stub", {
      requestSignUp: true,
      additionalData: { invitationId: INV_A, signupFields: VALID },
    });
    await finishSocial("stub", started);

    const userId = await userIdOf("social@example.com");
    expect(fixtureSignupRecorder.calls).toEqual([
      {
        userId,
        organizationId: world.orgA,
        values: { "fixture.company": "Acme", "fixture.terms": 2 },
        method: { kind: "social", providerId: "stub" },
        invitationId: INV_A,
      },
    ]);
  });
});

describe("public password sign-up joining the only organization (MULTI_ORG off)", () => {
  beforeEach(() => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    envOverrides.MULTI_ORG = false;
  });

  it("a throwing handler on a join without an invitation leaves no user, keeps the member count and touches no invitation", async () => {
    const settled = await seedSettledInvitations();
    failFixtureHandler();
    const membersBefore = await prisma.member.count({
      where: { organizationId: world.orgA },
    });

    const response = await signUp({ signupFields: VALID });

    expect(await response.json()).toMatchObject({
      code: "SIGNUP_HANDLER_FAILED",
    });
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
    expect(
      await prisma.member.count({ where: { organizationId: world.orgA } }),
    ).toBe(membersBefore);
    expect(await invitationStatus(settled.acceptedSameOrg)).toBe("accepted");
    expect(await invitationStatus(settled.canceledOtherOrg)).toBe("canceled");
  });
});

describe("social sign-up from the sign-up page (public, MULTI_ORG)", () => {
  it("requestSignUp with valid additionalData.signupFields → the handler gets the social method and the values", async () => {
    const started = await startSocial("stub", {
      requestSignUp: true,
      additionalData: { signupFields: { ...VALID, "extra.size": "s" } },
    });
    const callback = await finishSocial("stub", started);

    expect(callback.headers.get("location")).toBe("/dashboard");
    const userId = await userIdOf("social@example.com");
    expect(fixtureSignupRecorder.calls).toEqual([
      {
        userId,
        organizationId: await organizationOf(userId),
        values: { "fixture.company": "Acme", "fixture.terms": 2 },
        method: { kind: "social", providerId: "stub" },
        invitationId: null,
      },
    ]);
    expect(extraCalls.map((call) => call.values)).toEqual([
      { "extra.size": "s" },
    ]);
  });

  it("invalid additionalData.signupFields → 400 SIGNUP_FIELD_INVALID at /sign-in/social with no provider URL", async () => {
    const started = await startSocial("stub", {
      requestSignUp: true,
      additionalData: { signupFields: { "fixture.company": "Acme" } },
    });

    expect(started.start.status).toBe(400);
    expect(await started.start.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "fixture.terms",
    });
    expect(started.url).toBeUndefined();
    expect(await prisma.verification.count()).toBe(0);
  });

  it("requestSignUp without any signupFields → 400 SIGNUP_FIELD_INVALID with no provider URL", async () => {
    const started = await startSocial("stub", { requestSignUp: true });

    expect(started.start.status).toBe(400);
    expect(await started.start.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
    });
    expect(started.url).toBeUndefined();
  });

  it("an outdated consent version → 400 SIGNUP_CONSENT_OUTDATED at /sign-in/social", async () => {
    const started = await startSocial("stub", {
      requestSignUp: true,
      additionalData: { signupFields: { ...VALID, "fixture.terms": 1 } },
    });

    expect(started.start.status).toBe(400);
    expect(await started.start.json()).toMatchObject({
      code: "SIGNUP_CONSENT_OUTDATED",
      fieldId: "fixture.terms",
    });
    expect(started.url).toBeUndefined();
  });

  it("a provider with implicit sign-up off accepts requestSignUp with valid fields and creates the user", async () => {
    const started = await startSocial("stub-closed", {
      requestSignUp: true,
      additionalData: { signupFields: VALID },
    });
    const callback = await finishSocial("stub-closed", started);

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect(fixtureSignupRecorder.calls.map((call) => call.method)).toEqual([
      { kind: "social", providerId: "stub-closed" },
    ]);
  });
});

describe("the sign-up values survive the provider round trip only through serverContext", () => {
  it("a top-level signupFields forged in the stored state is ignored and the values arrive intact after JSON storage", async () => {
    const started = await startSocial("stub", {
      requestSignUp: true,
      additionalData: { signupFields: VALID },
    });
    const [row] = await prisma.verification.findMany();
    const stored = JSON.parse(row?.value ?? "{}") as Record<string, unknown>;
    await prisma.verification.update({
      where: { id: row?.id ?? "" },
      data: {
        value: JSON.stringify({
          ...stored,
          signupFields: { "fixture.company": "Forged Inc", "fixture.terms": 2 },
        }),
      },
    });

    await finishSocial("stub", started);

    expect(fixtureSignupRecorder.calls.map((call) => call.values)).toEqual([
      { "fixture.company": "Acme", "fixture.terms": 2 },
    ]);
  });

  it("the stored serverContext holds the values as a plain object, not an empty Map", async () => {
    await startSocial("stub", {
      requestSignUp: true,
      additionalData: { signupFields: VALID },
    });
    const [row] = await prisma.verification.findMany();
    const stored = JSON.parse(row?.value ?? "{}") as {
      serverContext?: { signupFields?: unknown };
    };

    expect(stored.serverContext?.signupFields).toEqual({
      fixture: { "fixture.company": "Acme", "fixture.terms": 2 },
    });
  });

  it("a consent version raised to 3 during the round trip still hands the accepted version 2 to the handler", async () => {
    const started = await startSocial("stub", {
      requestSignUp: true,
      additionalData: { signupFields: VALID },
    });
    fixtureTerms().version = 3;

    const callback = await finishSocial("stub", started);

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect(fixtureSignupRecorder.calls.map((call) => call.values)).toEqual([
      { "fixture.company": "Acme", "fixture.terms": 2 },
    ]);
  });

  it("signupFields sent without requestSignUp are not carried and no handler runs with them", async () => {
    const started = await startSocial("stub", {
      additionalData: { signupFields: VALID },
    });
    const [row] = await prisma.verification.findMany();
    const stored = JSON.parse(row?.value ?? "{}") as {
      serverContext?: { signupFields?: unknown };
    };

    expect(stored.serverContext?.signupFields).toBeUndefined();
    expect(started.url).toBeDefined();
  });
});

describe("a provider button on the sign-in page while a required field exists", () => {
  it("a new identity without requestSignUp gets no user and lands with signup_disabled", async () => {
    const started = await startSocial("stub-closed", {});
    const callback = await finishSocial("stub-closed", started);

    expect(errorOf(callback)).toBe("signup_disabled");
    expect(
      await prisma.user.count({ where: { email: "social@example.com" } }),
    ).toBe(0);
    expect(fixtureSignupRecorder.calls).toEqual([]);
  });

  it("an existing user with a linked account signs in normally", async () => {
    const user = await prisma.user.create({
      data: {
        email: "social@example.com",
        name: "Social",
        emailVerified: true,
        role: "user",
      },
      select: { id: true },
    });
    await prisma.account.create({
      data: {
        userId: user.id,
        providerId: "stub-closed",
        accountId: "stub-account-1",
      },
    });

    const started = await startSocial("stub-closed", {});
    const callback = await finishSocial("stub-closed", started);

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);
    expect(fixtureSignupRecorder.calls).toEqual([]);
  });
});

describe("self-service paths that collect no sign-up fields while a required field exists", () => {
  async function createUserAt(path: string, email: string): Promise<unknown> {
    const context = await auth.$context;
    try {
      await runWithEndpointContext(
        { context, path, headers: new Headers() } as never,
        () =>
          context.internalAdapter.createUser(
            { email, name: "Magic", emailVerified: true },
            { method: "test" },
          ),
      );
    } catch (error) {
      return error;
    }
    return null;
  }

  it("a public user creation at /magic-link/verify is refused with SIGNUP_DISABLED and leaves no user row", async () => {
    const error = await createUserAt("/magic-link/verify", "magic@example.com");

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      body: { code: "SIGNUP_DISABLED", message: "Sign-up is disabled" },
    });
    expect(
      await prisma.user.count({ where: { email: "magic@example.com" } }),
    ).toBe(0);
    expect(fixtureSignupRecorder.calls).toEqual([]);
  });

  it("a public user creation at /sign-in/email-otp is refused with SIGNUP_DISABLED and leaves no user row", async () => {
    const error = await createUserAt("/sign-in/email-otp", "otp@example.com");

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      body: { code: "SIGNUP_DISABLED", message: "Sign-up is disabled" },
    });
    expect(
      await prisma.user.count({ where: { email: "otp@example.com" } }),
    ).toBe(0);
  });

  it("an admin-created user at /admin/create-user is still created", async () => {
    const error = await createUserAt(
      "/admin/create-user",
      "admin-made@example.com",
    );

    expect(error).toBeNull();
    expect(
      await prisma.user.count({ where: { email: "admin-made@example.com" } }),
    ).toBe(1);
  });
});
