import { fc, test } from "@fast-check/vitest";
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
import type { SignupHandlerInput } from "@/shared/lib/auth/signup-handlers";

const { envOverrides, handlerCalls } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  handlerCalls: [] as SignupHandlerInput[],
}));

vi.mock("@/gato.config", () => ({
  default: {
    auth: { magicLink: true },
    security: { requestTenantGuard: "error" },
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    signupFieldDefinitions: [],
    signupHandlers: [
      {
        module: "probe",
        value: async (input: SignupHandlerInput) => {
          handlerCalls.push(input);
        },
      },
    ],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    gatoConfig: { auth: { magicLink: true } },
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
    authPlugins: [],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import {
  captureMail,
  useMailTransport,
  type MailCapture,
} from "@/shared/lib/mail/testing";

let mailCapture: MailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { findHintableInvitation } from "@/shared/lib/auth/magic-link-invitation-hint";
import { magicLinkEmailForToken } from "@/shared/lib/auth/magic-link-preview";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-20T10:00:00.000Z");
const IN_FIFTEEN_MINUTES = new Date("2026-12-20T10:15:00.000Z");
const AN_HOUR_AGO = new Date("2026-12-20T09:00:00.000Z");

const INV_A = "11111111-1111-4111-8111-111111111111";
const INV_OLD = "22222222-2222-4222-8222-222222222222";
const INV_B = "33333333-3333-4333-8333-333333333333";
const INV_TWICE_A = "44444444-4444-4444-8444-444444444444";
const INV_TWICE_B = "55555555-5555-4555-8555-555555555555";

const KNOWN_COOLDOWN =
  "throttle:magic-link:25f7e41ebbf138de7854fe2d8e80198fa18997ef6011874b419ed2d60a171820";

const BANNED_TOKEN = "fixture-token-banned";
const BANNED_IDENTIFIER =
  "magic-link:nMmDHDeW0g3uwrhSwuRzdktUD--Jozo-9sV7CeGh2uQ";
const EXPIRED_TOKEN = "fixture-token-expired";
const EXPIRED_IDENTIFIER =
  "magic-link:ug7JNfIUj8Bpy1-ML_Dn8R80xQv1Z4UWsMDpwa1OLSs";
const IMPERSONATED_TOKEN = "fixture-token-impersonated";
const IMPERSONATED_IDENTIFIER =
  "magic-link:o396YhgFddBfMS0d2eGws0Z6cbJFoShEZMlZRbbotM4";
const FETCH_SITE_TOKEN = "fixture-token-fetch-site";
const FETCH_SITE_IDENTIFIER =
  "magic-link:zagA2Uk4MXCbmXgbvYok0YeH4sHnIM9C84HGGZBs2zA";
const LANDING_EXPIRED_TOKEN = "fixture-token-landing-expired";
const LANDING_EXPIRED_IDENTIFIER =
  "magic-link:xEC6lx5LbB0Tg2b1PI0Rrh9EM2_z5Z1gHsiR9gV4Jsk";

const LANDING_URL =
  /^http:\/\/localhost:3000\/en\/magic-link\?token=[A-Za-z]{32}&next=%2Fsettings$/;

let world: { ownerId: string; adminId: string; orgA: string; orgB: string };

function requestLink(
  email: string,
  body: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/magic-link`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        cookie: "NEXT_LOCALE=en",
        ...headers,
      },
      body: JSON.stringify({ email, callbackURL: "/settings", ...body }),
    }),
  );
}

function verify(
  token: string,
  options: { cookie?: string; query?: string; fetchSite?: string } = {},
): Promise<Response> {
  const query =
    options.query ??
    "callbackURL=%2Fen%2Fsettings&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link";
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}&${query}`,
      {
        method: "GET",
        headers: {
          cookie: options.cookie ?? "NEXT_LOCALE=en",
          ...(options.fetchSite === undefined
            ? {}
            : { "sec-fetch-site": options.fetchSite }),
        },
      },
    ),
  );
}

function linkMailsTo(email: string) {
  return mailCapture.sent.filter(
    (entry) => entry.to === email && entry.templateId === "auth.magic-link",
  );
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 400));
}

function outlastDetachedDelivery(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 2000));
}

async function untilNoNewMail(): Promise<void> {
  let seen = -1;
  while (seen !== mailCapture.sent.length) {
    seen = mailCapture.sent.length;
    await outlastDetachedDelivery();
  }
}

async function waitForLinkMails(email: string, count: number) {
  await vi.waitFor(() => expect(linkMailsTo(email)).toHaveLength(count), {
    timeout: 4000,
  });
  await settle();
  const mails = linkMailsTo(email);
  expect(mails).toHaveLength(count);
  return mails;
}

function linkMailsWithNext(email: string, next: string) {
  return linkMailsTo(email).filter(
    (entry) => new URL(signInUrlOf(entry)).searchParams.get("next") === next,
  );
}

function signInUrlOf(entry: { props: unknown } | undefined): string {
  return (entry?.props as { signInUrl?: string } | undefined)?.signInUrl ?? "";
}

function tokenOf(entry: { props: unknown } | undefined): string {
  return new URL(signInUrlOf(entry)).searchParams.get("token") ?? "";
}

async function requestedToken(
  email: string,
  body: Record<string, unknown> = {},
): Promise<string> {
  await requestLink(email, body);
  const mails = await waitForLinkMails(email, 1);
  return tokenOf(mails[0]);
}

async function answerOf(response: Response) {
  const text = await response.text();
  return {
    status: response.status,
    body: text === "" ? null : (JSON.parse(text) as unknown),
  };
}

async function insertTokenRow(input: {
  identifier: string;
  email: string;
  name: string;
  expiresAt: Date;
}): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier: input.identifier,
      value: JSON.stringify({
        type: "magic-link",
        email: input.email,
        name: input.name,
      }),
      expiresAt: input.expiresAt,
    },
  });
}

async function invite(input: {
  id: string;
  organizationId: string;
  email: string;
  expiresAt: Date;
  createdAt: Date;
  status?: "pending" | "accepted" | "canceled";
}): Promise<void> {
  await prisma.invitation.create({
    data: {
      id: input.id,
      organizationId: input.organizationId,
      inviterId: world.ownerId,
      email: input.email,
      role: "member",
      status: input.status ?? "pending",
      expiresAt: input.expiresAt,
      createdAt: input.createdAt,
    },
  });
}

async function withPassword(userId: string): Promise<void> {
  await prisma.account.create({
    data: {
      userId,
      accountId: userId,
      providerId: "credential",
      password: "stored-password-hash",
    },
  });
}

async function statusOf(invitationId: string): Promise<string> {
  const invitation = await prisma.invitation.findUniqueOrThrow({
    where: { id: invitationId },
    select: { status: true },
  });
  return invitation.status;
}

async function membershipsOf(email: string) {
  return prisma.member.findMany({
    where: { user: { email } },
    select: { organizationId: true, role: true },
  });
}

async function sessionsOf(email: string): Promise<number> {
  return prisma.session.count({ where: { user: { email } } });
}

async function usersWithEmail(email: string): Promise<number> {
  return prisma.user.count({ where: { email } });
}

async function rowsWithIdentifierPrefix(prefix: string): Promise<number> {
  return prisma.verification.count({
    where: { identifier: { startsWith: prefix } },
  });
}

async function cookieFor(token: string): Promise<string> {
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = false;
  envOverrides.MULTI_ORG = false;
  handlerCalls.length = 0;
  mailCapture.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com" });
  const admin = await createUser({ email: "admin@example.com", role: "admin" });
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
    ownerId: owner.id,
    adminId: admin.id,
    orgA: orgA.id,
    orgB: orgB.id,
  };
  const known = await createUser({ email: "known@example.com" });
  await withPassword(known.id);
  const unverified = await prisma.user.create({
    data: {
      email: "unverified@example.com",
      name: "unverified",
      emailVerified: false,
    },
  });
  await withPassword(unverified.id);
  await prisma.user.create({
    data: {
      email: "banned@example.com",
      name: "banned",
      emailVerified: true,
      banned: true,
      banExpires: null,
    },
  });
  await prisma.user.create({
    data: {
      email: "lifted@example.com",
      name: "lifted",
      emailVerified: true,
      banned: true,
      banExpires: new Date("2026-12-19T00:00:00.000Z"),
    },
  });
  await createUser({ email: "root@example.com", role: "superadmin" });
  await invite({
    id: INV_A,
    organizationId: world.orgA,
    email: "invited@example.com",
    expiresAt: new Date("2026-12-27T00:00:00.000Z"),
    createdAt: new Date("2026-12-10T00:00:00.000Z"),
  });
  await invite({
    id: INV_OLD,
    organizationId: world.orgA,
    email: "late@example.com",
    expiresAt: new Date("2026-12-19T00:00:00.000Z"),
    createdAt: new Date("2026-12-10T00:00:00.000Z"),
  });
  await invite({
    id: INV_B,
    organizationId: world.orgB,
    email: "other@example.com",
    expiresAt: new Date("2026-12-27T00:00:00.000Z"),
    createdAt: new Date("2026-12-10T00:00:00.000Z"),
  });
  await invite({
    id: INV_TWICE_A,
    organizationId: world.orgA,
    email: "twice@example.com",
    expiresAt: new Date("2026-12-27T00:00:00.000Z"),
    createdAt: new Date("2026-12-18T00:00:00.000Z"),
  });
  await invite({
    id: INV_TWICE_B,
    organizationId: world.orgB,
    email: "twice@example.com",
    expiresAt: new Date("2026-12-27T00:00:00.000Z"),
    createdAt: new Date("2026-12-19T00:00:00.000Z"),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a sign-in link for an existing user", () => {
  it("answers 200 { status: true } and mails one en link to the landing page", async () => {
    const response = await requestLink("known@example.com");

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    const mails = await waitForLinkMails("known@example.com", 1);
    expect(mails[0]).toMatchObject({
      templateId: "auth.magic-link",
      subject: "Your sign-in link",
      locale: "en",
    });
    expect(signInUrlOf(mails[0])).toMatch(LANDING_URL);
  });

  it("stores only a hashed token that expires 15 minutes after it was created", async () => {
    const token = await requestedToken("known@example.com");

    const rows = await prisma.verification.findMany({
      select: {
        identifier: true,
        value: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    const linkRows = rows.filter((row) =>
      row.identifier.startsWith("magic-link:"),
    );
    expect(linkRows).toHaveLength(1);
    expect(
      rows.filter(
        (row) => row.identifier.includes(token) || row.value.includes(token),
      ),
    ).toEqual([]);
    const lifetime =
      (linkRows[0]?.expiresAt.getTime() ?? 0) -
      (linkRows[0]?.createdAt?.getTime() ?? 0);
    expect(Math.abs(lifetime - 900000)).toBeLessThanOrEqual(1000);
  });

  it("verify signs in: 302 to /en/settings, a session cookie and a session row", async () => {
    const token = await requestedToken("known@example.com");

    const response = await verify(token);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/settings",
    );
    expect(response.headers.getSetCookie().join("; ")).toContain(
      "better-auth.session_token=",
    );
    expect(await sessionsOf("known@example.com")).toBe(1);
  });

  it("a second verify with the same token lands on the magic-link error INVALID_TOKEN", async () => {
    const token = await requestedToken("known@example.com");
    await verify(token);

    const response = await verify(token);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN",
    );
    expect(await sessionsOf("known@example.com")).toBe(1);
  });

  it("an expired token lands on INVALID_TOKEN and signs nobody in", async () => {
    await insertTokenRow({
      identifier: EXPIRED_IDENTIFIER,
      email: "known@example.com",
      name: "known",
      expiresAt: AN_HOUR_AGO,
    });

    const response = await verify(EXPIRED_TOKEN);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN",
    );
    expect(await sessionsOf("known@example.com")).toBe(0);
  });
});

describe("where a verify request comes from", () => {
  beforeEach(async () => {
    await insertTokenRow({
      identifier: FETCH_SITE_IDENTIFIER,
      email: "known@example.com",
      name: "known",
      expiresAt: IN_FIFTEEN_MINUTES,
    });
  });

  it.each(["cross-site", "same-site", "none"])(
    "%s goes to the landing page without a session or a cookie, and the token still signs in from the app",
    async (fetchSite) => {
      const refused = await verify(FETCH_SITE_TOKEN, { fetchSite });

      expect(refused.status).toBe(302);
      expect(refused.headers.get("location")).toBe(
        "http://localhost:3000/en/magic-link?token=fixture-token-fetch-site&next=%2Fen%2Fsettings",
      );
      expect(refused.headers.getSetCookie()).toEqual([]);
      expect(await sessionsOf("known@example.com")).toBe(0);
      expect(
        await prisma.verification.count({
          where: { identifier: FETCH_SITE_IDENTIFIER },
        }),
      ).toBe(1);

      const accepted = await verify(FETCH_SITE_TOKEN, {
        fetchSite: "same-origin",
      });

      expect(accepted.status).toBe(302);
      expect(accepted.headers.get("location")).toBe(
        "http://localhost:3000/en/settings",
      );
      expect(accepted.headers.getSetCookie().join("; ")).toContain(
        "better-auth.session_token=",
      );
      expect(await sessionsOf("known@example.com")).toBe(1);
    },
  );

  it("a request without the header signs in", async () => {
    const response = await verify(FETCH_SITE_TOKEN);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/settings",
    );
    expect(await sessionsOf("known@example.com")).toBe(1);
  });

  it("a cross-site request with a default-locale callback goes to the landing page without a prefix", async () => {
    const response = await verify(FETCH_SITE_TOKEN, {
      fetchSite: "cross-site",
      query: "callbackURL=%2Fsettings",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/magic-link?token=fixture-token-fetch-site&next=%2Fsettings",
    );
  });

  it("a cross-site request with a callback on another origin goes to the landing page with the home path", async () => {
    const response = await verify(FETCH_SITE_TOKEN, {
      fetchSite: "cross-site",
      query: "callbackURL=https%3A%2F%2Fevil.example%2Fen%2Fx",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/magic-link?token=fixture-token-fetch-site&next=%2Fdashboard",
    );
    expect(await sessionsOf("known@example.com")).toBe(0);
  });

  it("a used token opened directly goes to the landing page, not to the sign-in error", async () => {
    await verify(FETCH_SITE_TOKEN, { fetchSite: "same-origin" });

    const response = await verify(FETCH_SITE_TOKEN, { fetchSite: "none" });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/magic-link?token=fixture-token-fetch-site&next=%2Fen%2Fsettings",
    );
  });

  it("a used token from the landing page button lands on INVALID_TOKEN", async () => {
    await verify(FETCH_SITE_TOKEN, { fetchSite: "same-origin" });

    const response = await verify(FETCH_SITE_TOKEN, {
      fetchSite: "same-origin",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN",
    );
    expect(await sessionsOf("known@example.com")).toBe(1);
  });
});

describe("unusual verify requests", () => {
  beforeEach(async () => {
    await insertTokenRow({
      identifier: FETCH_SITE_IDENTIFIER,
      email: "known@example.com",
      name: "known",
      expiresAt: IN_FIFTEEN_MINUTES,
    });
  });

  it("treats a repeated error callback as absent and uses the default sign-in page", async () => {
    const response = await verify(FETCH_SITE_TOKEN, {
      query:
        "callbackURL=%2Fen%2Fsettings&errorCallbackURL=%2Fen%2Fsign-in&errorCallbackURL=%2Fen%2Fsign-in",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/sign-in?method=magic-link&error=VALIDATION_ERROR",
    );
    expect(await sessionsOf("known@example.com")).toBe(0);
  });

  it("treats a repeated token as absent: a cross-site request gets the error page, not a landing page with both tokens", async () => {
    const response = await verify(FETCH_SITE_TOKEN, {
      fetchSite: "cross-site",
      query:
        "token=other&callbackURL=%2Fen%2Fsettings&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=VALIDATION_ERROR",
    );
    expect(await sessionsOf("known@example.com")).toBe(0);
  });

  it("a verify without a callback signs in and keeps better-auth's own 200 JSON answer", async () => {
    const response = await verify(FETCH_SITE_TOKEN, { query: "" });

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.json()).toMatchObject({
      user: { email: "known@example.com" },
    });
    expect(response.headers.getSetCookie().join("; ")).toContain(
      "better-auth.session_token=",
    );
    expect(await sessionsOf("known@example.com")).toBe(1);
  });
});

describe("invite-only sign-up through a link", () => {
  it("an unknown address gets the same answer, no mail and no user row", async () => {
    const response = await requestLink("stranger@example.com");

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    await settle();
    expect(
      mailCapture.sent.filter((entry) => entry.to === "stranger@example.com"),
    ).toEqual([]);
    expect(await usersWithEmail("stranger@example.com")).toBe(0);
  });

  it("a link is mailed only to the exact invited address, any other address gets the answer for an unknown one", async () => {
    const response = await requestLink("invite_@example.com");

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    await settle();
    expect(mailCapture.sent).toEqual([]);
    expect(await rowsWithIdentifierPrefix("magic-link-invitation:")).toBe(0);
    expect(await usersWithEmail("invite_@example.com")).toBe(0);
    expect(await statusOf(INV_A)).toBe("pending");
  });

  it("an address with an underscore gets a link for its own invitation in any letter case", async () => {
    await prisma.invitation.update({
      where: { id: INV_A },
      data: { email: "ann_@example.com" },
    });

    const response = await requestLink("ANN_@example.com");

    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(mailCapture.sent).toHaveLength(1), {
      timeout: 4000,
    });
  });

  it.each(["invite_@example.com", "%@example.com", "invited\\@example.com"])(
    "an invitation page gives the hint for the exact address, tried with %s",
    async (email) => {
      expect(
        await findHintableInvitation({ invitationId: INV_A, email, now: NOW }),
      ).toBeNull();
    },
  );

  it("an invitation page gives the hint for the invited address in another letter case", async () => {
    expect(
      await findHintableInvitation({
        invitationId: INV_A,
        email: "INVITED@example.com",
        now: NOW,
      }),
    ).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("the holder of INV_A gets a link that creates the user as a member of ORG_A only", async () => {
    const token = await requestedToken("invited@example.com");

    const response = await verify(token);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/dashboard",
    );
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "invited@example.com" },
      select: { id: true, name: true, emailVerified: true },
    });
    expect(user).toMatchObject({ name: "invited", emailVerified: true });
    expect(await membershipsOf("invited@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_A)).toBe("accepted");
    expect(await statusOf(INV_B)).toBe("pending");
    expect(
      await prisma.member.count({ where: { organizationId: world.orgB } }),
    ).toBe(1);
    expect(handlerCalls).toEqual([
      {
        userId: user.id,
        organizationId: world.orgA,
        values: {},
        method: { kind: "magic-link" },
        invitationId: INV_A,
      },
    ]);
  });

  it("the holder of a canceled invitation gets no mail", async () => {
    await invite({
      id: "66666666-6666-4666-8666-666666666666",
      organizationId: world.orgA,
      email: "gone@example.com",
      expiresAt: new Date("2026-12-27T00:00:00.000Z"),
      createdAt: new Date("2026-12-10T00:00:00.000Z"),
      status: "canceled",
    });

    const response = await requestLink("gone@example.com");

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    await settle();
    expect(linkMailsTo("gone@example.com")).toEqual([]);
  });

  it("the holder of an expired invitation gets no mail", async () => {
    const response = await requestLink("late@example.com");

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    await settle();
    expect(linkMailsTo("late@example.com")).toEqual([]);
  });
});

describe("public multi-organization sign-up through a link", () => {
  beforeEach(() => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    envOverrides.MULTI_ORG = true;
  });

  it("creates the user named after the local part, owning a new organization", async () => {
    const token = await requestedToken("founder@example.com");

    const response = await verify(token);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/dashboard",
    );
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "founder@example.com" },
      select: { name: true },
    });
    expect(user.name).toBe("founder");
    const memberships = await prisma.member.findMany({
      where: { user: { email: "founder@example.com" } },
      select: { role: true, organization: { select: { name: true } } },
    });
    expect(memberships).toEqual([
      { role: "owner", organization: { name: "founder — organizacja" } },
    ]);
  });

  it("ignores a name and metadata the client puts in the request body", async () => {
    const token = await requestedToken("founder@example.com", {
      name: "<script>",
      metadata: { a: 1 },
    });

    await verify(token);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "founder@example.com" },
      select: { name: true },
    });
    expect(user.name).toBe("founder");
  });
});

describe("suspended users", () => {
  it("a banned address gets no mail", async () => {
    const response = await requestLink("banned@example.com");

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    await settle();
    expect(linkMailsTo("banned@example.com")).toEqual([]);
  });

  it("a link for a banned user lands on the magic-link error BANNED_USER without a session", async () => {
    await insertTokenRow({
      identifier: BANNED_IDENTIFIER,
      email: "banned@example.com",
      name: "banned",
      expiresAt: IN_FIFTEEN_MINUTES,
    });

    const response = await verify(BANNED_TOKEN);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=BANNED_USER",
    );
    expect(await sessionsOf("banned@example.com")).toBe(0);
  });

  it("a user whose ban ended gets one mail", async () => {
    await requestLink("lifted@example.com");

    await waitForLinkMails("lifted@example.com", 1);
  });
});

describe("the per-address cooldown", () => {
  it("two concurrent requests mail once, a third right after still once, and after the cooldown a fourth mails again", async () => {
    const [first, second] = await Promise.all([
      requestLink("known@example.com"),
      requestLink("known@example.com"),
    ]);

    expect(await answerOf(first)).toEqual({
      status: 200,
      body: { status: true },
    });
    expect(await answerOf(second)).toEqual({
      status: 200,
      body: { status: true },
    });
    await waitForLinkMails("known@example.com", 1);

    const third = await requestLink("known@example.com");
    expect(await answerOf(third)).toEqual({
      status: 200,
      body: { status: true },
    });
    await settle();
    expect(linkMailsTo("known@example.com")).toHaveLength(1);

    await prisma.verification.updateMany({
      where: { identifier: KNOWN_COOLDOWN },
      data: { expiresAt: new Date("2000-01-01T00:00:00.000Z") },
    });
    const fourth = await requestLink("known@example.com");
    expect(await answerOf(fourth)).toEqual({
      status: 200,
      body: { status: true },
    });
    await waitForLinkMails("known@example.com", 2);
  });

  it("the cooldown of one address does not hold back another", async () => {
    await requestLink("known@example.com");
    await waitForLinkMails("known@example.com", 1);

    await requestLink("lifted@example.com");

    await waitForLinkMails("lifted@example.com", 1);
  });
});

describe("delivery does not hold the answer", () => {
  let logs: LogCapture | null = null;
  let transport: { restore(): void } | null = null;
  let releasePending: (() => void) | null = null;

  beforeEach(() => {
    mailCapture.restore();
  });

  afterEach(async () => {
    releasePending?.();
    releasePending = null;
    await settle();
    transport?.restore();
    transport = null;
    logs?.restore();
    logs = null;
    mailCapture = captureMail();
  });

  it("answers 200 { status: true } while the mail transport never finishes", async () => {
    transport = useMailTransport({
      id: "never",
      send: () =>
        new Promise((resolve) => {
          releasePending = () => resolve({ id: null });
        }),
    });

    const response = await requestLink("known@example.com");

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
  }, 5000);

  it("answers 200 { status: true } when the transport fails and logs the masked address", async () => {
    logs = captureLogs();
    transport = useMailTransport({
      id: "failing",
      send: async () => {
        throw new Error("smtp down");
      },
    });

    const response = await requestLink("known@example.com");

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    await vi.waitFor(
      () =>
        expect(
          logs?.records.filter(
            (record) => record.message === "[AUTH] Sign-in link not delivered",
          ),
        ).toEqual([
          expect.objectContaining({
            level: "error",
            attributes: expect.objectContaining({ to: "kn***@example.com" }),
          }),
        ]),
      { timeout: 4000 },
    );
  });
});

const fixtureAddress = fc.constantFrom(
  "known@example.com",
  "unverified@example.com",
  "banned@example.com",
  "lifted@example.com",
  "root@example.com",
  "invited@example.com",
  "late@example.com",
  "twice@example.com",
  "stranger@example.com",
  "KNOWN@EXAMPLE.COM",
);
const generatedAddress = fc
  .tuple(
    fc.stringMatching(/^[a-z0-9]{1,12}([._+-][a-z0-9]{1,8}){0,2}$/),
    fc.constantFrom("example.com", "example.org", "mail.example.net"),
  )
  .map(([local, domain]) => `${local}@${domain}`);

describe("the same answer for every address", () => {
  afterAll(async () => {
    await untilNoNewMail();
  });

  test.prop([fc.oneof(fixtureAddress, generatedAddress)], { numRuns: 20 })(
    "is 200 with exactly { status: true }",
    async (email) => {
      const response = await requestLink(email);

      expect(await answerOf(response)).toEqual({
        status: 200,
        body: { status: true },
      });
    },
  );
});

describe("magic link during impersonation", () => {
  async function impersonationCookie(): Promise<{
    cookie: string;
    sessionId: string;
  }> {
    const known = await prisma.user.findUniqueOrThrow({
      where: { email: "known@example.com" },
      select: { id: true },
    });
    const session = await prisma.session.create({
      data: {
        userId: known.id,
        token: "token-impersonated-known",
        expiresAt: new Date("2026-12-20T11:00:00.000Z"),
        activeOrganizationId: world.orgA,
        impersonatedBy: world.adminId,
      },
      select: { id: true },
    });
    return {
      cookie: await cookieFor("token-impersonated-known"),
      sessionId: session.id,
    };
  }

  it("refuses a link request with 403 IMPERSONATION_BLOCKED", async () => {
    const { cookie } = await impersonationCookie();

    const response = await requestLink(
      "known@example.com",
      { callbackURL: "/impersonation-probe" },
      { cookie },
    );

    expect(response.status).toBe(403);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "IMPERSONATION_BLOCKED",
    );
    expect(
      await prisma.verification.count({
        where: { identifier: { startsWith: "magic-link:" } },
      }),
    ).toBe(0);
    await outlastDetachedDelivery();
    expect(
      linkMailsWithNext("known@example.com", "/impersonation-probe"),
    ).toEqual([]);
  });

  it("redirects a verify to the magic-link error, keeps the impersonation and the token", async () => {
    const { cookie, sessionId } = await impersonationCookie();
    await insertTokenRow({
      identifier: IMPERSONATED_IDENTIFIER,
      email: "known@example.com",
      name: "known",
      expiresAt: IN_FIFTEEN_MINUTES,
    });

    const response = await verify(IMPERSONATED_TOKEN, { cookie });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/sign-in?method=magic-link&error=IMPERSONATION_BLOCKED",
    );
    expect(await prisma.session.count({ where: { id: sessionId } })).toBe(1);
    expect(
      await prisma.verification.count({
        where: { identifier: IMPERSONATED_IDENTIFIER },
      }),
    ).toBe(1);
  });

  it.each(["cross-site", "same-site", "none"])(
    "refuses a %s verify with the impersonation error before the landing page redirect",
    async (fetchSite) => {
      const { cookie, sessionId } = await impersonationCookie();
      await insertTokenRow({
        identifier: IMPERSONATED_IDENTIFIER,
        email: "known@example.com",
        name: "known",
        expiresAt: IN_FIFTEEN_MINUTES,
      });

      const response = await verify(IMPERSONATED_TOKEN, { cookie, fetchSite });

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(
        "http://localhost:3000/sign-in?method=magic-link&error=IMPERSONATION_BLOCKED",
      );
      expect(await prisma.session.count({ where: { id: sessionId } })).toBe(1);
      expect(
        await prisma.verification.count({
          where: { identifier: IMPERSONATED_IDENTIFIER },
        }),
      ).toBe(1);
    },
  );
});

describe("other existing accounts", () => {
  it("an unverified password user signs in, becomes verified and loses the password account", async () => {
    const token = await requestedToken("unverified@example.com");

    const response = await verify(token);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/settings",
    );
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "unverified@example.com" },
      select: { id: true, emailVerified: true },
    });
    expect(user.emailVerified).toBe(true);
    expect(
      await prisma.account.count({
        where: { userId: user.id, providerId: "credential" },
      }),
    ).toBe(0);
  });

  it("a superadmin gets a link and signs in with it", async () => {
    const token = await requestedToken("root@example.com");

    await verify(token);

    expect(await sessionsOf("root@example.com")).toBe(1);
  });
});

describe("a link from an invitation page", () => {
  it("joins the invitation the page named, not the oldest", async () => {
    const token = await requestedToken("twice@example.com", {
      callbackURL: `/accept-invitation/${INV_TWICE_B}`,
    });

    const response = await verify(token);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/dashboard",
    );
    expect(await membershipsOf("twice@example.com")).toEqual([
      { organizationId: world.orgB, role: "member" },
    ]);
    expect(await statusOf(INV_TWICE_B)).toBe("accepted");
    expect(await statusOf(INV_TWICE_A)).toBe("pending");
  });

  it("joins the invitation the link value of the page named, not the oldest", async () => {
    const token = await requestedToken("twice@example.com", {
      callbackURL: `/accept-invitation/${createInvitationLinkValue({
        id: INV_TWICE_B,
        email: "twice@example.com",
      })}`,
    });

    await verify(token);

    expect(await membershipsOf("twice@example.com")).toEqual([
      { organizationId: world.orgB, role: "member" },
    ]);
    expect(await statusOf(INV_TWICE_B)).toBe("accepted");
    expect(await statusOf(INV_TWICE_A)).toBe("pending");
  });

  it("stores the bare id, not the link value, as the hint", async () => {
    await requestedToken("twice@example.com", {
      callbackURL: `/accept-invitation/${createInvitationLinkValue({
        id: INV_TWICE_B,
        email: "twice@example.com",
      })}`,
    });

    expect(
      await prisma.verification.findMany({
        where: { identifier: { startsWith: "magic-link-invitation:" } },
        select: { value: true },
      }),
    ).toEqual([{ value: "55555555-5555-4555-8555-555555555555" }]);
  });

  it("joins the invitation a page with a locale prefix named, not the oldest", async () => {
    const token = await requestedToken("twice@example.com", {
      callbackURL: `/en/accept-invitation/${INV_TWICE_B}`,
    });

    expect(
      await prisma.verification.findMany({
        where: { identifier: { startsWith: "magic-link-invitation:" } },
        select: { value: true },
      }),
    ).toEqual([{ value: "55555555-5555-4555-8555-555555555555" }]);

    await verify(token);

    expect(await membershipsOf("twice@example.com")).toEqual([
      { organizationId: world.orgB, role: "member" },
    ]);
    expect(await statusOf(INV_TWICE_B)).toBe("accepted");
    expect(await statusOf(INV_TWICE_A)).toBe("pending");
  });

  it("stores no hint for another address's invitation on a page with a locale prefix", async () => {
    const token = await requestedToken("twice@example.com", {
      callbackURL: `/en/accept-invitation/${INV_B}`,
    });

    expect(await rowsWithIdentifierPrefix("magic-link-invitation:")).toBe(0);
    await verify(token);

    expect(await membershipsOf("twice@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_B)).toBe("pending");
  });

  it("without an invitation page the oldest invitation wins", async () => {
    const token = await requestedToken("twice@example.com");

    await verify(token);

    expect(await membershipsOf("twice@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_TWICE_A)).toBe("accepted");
    expect(await statusOf(INV_TWICE_B)).toBe("pending");
  });

  it("stores no hint for an invitation of another address", async () => {
    const token = await requestedToken("twice@example.com", {
      callbackURL: `/accept-invitation/${INV_B}`,
    });

    expect(await rowsWithIdentifierPrefix("magic-link-invitation:")).toBe(0);
    await verify(token);

    expect(await membershipsOf("twice@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_B)).toBe("pending");
  });

  it("the verify URL cannot name the invitation", async () => {
    const token = await requestedToken("twice@example.com");

    await verify(token, {
      query: `invitationId=${INV_TWICE_B}&callbackURL=%2Fen%2Faccept-invitation%2F${INV_TWICE_B}&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link`,
    });

    expect(await membershipsOf("twice@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_TWICE_B)).toBe("pending");
  });

  it("a hint whose invitation was canceled before verify falls back to the oldest", async () => {
    const token = await requestedToken("twice@example.com", {
      callbackURL: `/accept-invitation/${INV_TWICE_B}`,
    });
    await prisma.invitation.update({
      where: { id: INV_TWICE_B },
      data: { status: "canceled" },
    });

    await verify(token);

    expect(await membershipsOf("twice@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
  });
});

describe("the landing page read", () => {
  it("names the account without consuming the token, and finds nothing after verify", async () => {
    const token = await requestedToken("known@example.com");

    expect(await magicLinkEmailForToken(token, NOW)).toBe("known@example.com");
    expect(await rowsWithIdentifierPrefix("magic-link:")).toBe(1);

    const response = await verify(token);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/settings",
    );
    expect(await magicLinkEmailForToken(token, NOW)).toBeNull();
  });

  it("finds nothing for an unknown token", async () => {
    expect(await magicLinkEmailForToken("unknown-token", NOW)).toBeNull();
  });

  it("finds nothing for an expired row and leaves it for better-auth", async () => {
    await insertTokenRow({
      identifier: LANDING_EXPIRED_IDENTIFIER,
      email: "known@example.com",
      name: "known",
      expiresAt: AN_HOUR_AGO,
    });

    expect(await magicLinkEmailForToken(LANDING_EXPIRED_TOKEN, NOW)).toBeNull();
    expect(
      await prisma.verification.count({
        where: { identifier: LANDING_EXPIRED_IDENTIFIER },
      }),
    ).toBe(1);
  });
});
