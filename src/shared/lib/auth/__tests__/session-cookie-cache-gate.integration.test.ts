import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

let ownerId: string;
let organizationId: string;
let cookieHeader: string;

async function sessionTokenCookie(userId: string) {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

async function warmCookieCache(tokenCookie: string) {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/get-session`, {
      headers: { cookie: tokenCookie },
    }),
  );
  const dataCookie = response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .find((entry) => entry.startsWith("better-auth.session_data="));
  expect(dataCookie).toBeDefined();
  return `${tokenCookie}; ${dataCookie}`;
}

async function call(method: "GET" | "POST", path: string, body?: unknown) {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method,
      headers: {
        cookie: cookieHeader,
        origin: ORIGIN,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

const invite = () =>
  call("POST", "/organization/invite-member", {
    email: "new@a.example",
    role: "member",
    organizationId,
  });
const ACCOUNT_PAGE_ONLY_BODY = {
  code: "ACCOUNT_PAGE_ONLY",
  message: "This change is only available on the account page",
};

const rename = () => call("POST", "/update-user", { name: "Renamed" });
const listAccounts = () => call("GET", "/list-accounts");
const getSession = () => call("GET", "/get-session");

beforeEach(async () => {
  await resetDatabase();
  const owner = await createUser({ email: "o1@a.example", role: "admin" });
  ownerId = owner.id;
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  organizationId = org.id;
  cookieHeader = await warmCookieCache(await sessionTokenCookie(owner.id));
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a valid session with a warm cookie cache", () => {
  it("is accepted by invite-member and list-accounts", async () => {
    expect((await invite()).status).toBe(200);
    expect((await listAccounts()).status).toBe(200);
  });

  it("is refused by POST /update-user with 403 ACCOUNT_PAGE_ONLY", async () => {
    const response = await rename();

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(ACCOUNT_PAGE_ONLY_BODY);
  });
});

describe.each([
  [
    "ban",
    async () => {
      await prisma.user.update({
        where: { id: ownerId },
        data: { banned: true, banReason: "test" },
      });
      await prisma.session.deleteMany({ where: { userId: ownerId } });
    },
  ],
  [
    "session revocation",
    async () => {
      await prisma.session.deleteMany({ where: { userId: ownerId } });
    },
  ],
])("a stale cookie cache after %s", (_event, removeSessions) => {
  beforeEach(async () => {
    await removeSessions();
  });

  it("rejects POST /organization/invite-member with 401", async () => {
    expect((await invite()).status).toBe(401);
    expect(await prisma.invitation.count()).toBe(0);
  });

  it("rejects POST /update-user with 403 ACCOUNT_PAGE_ONLY and keeps the name", async () => {
    const response = await rename();

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(ACCOUNT_PAGE_ONLY_BODY);
    const row = await prisma.user.findUniqueOrThrow({
      where: { id: ownerId },
      select: { name: true },
    });
    expect(row.name).toBe("o1");
  });

  it("rejects GET /list-accounts with 401", async () => {
    expect((await listAccounts()).status).toBe(401);
  });

  it("does not gate a server-side auth.api call without a request", async () => {
    const organizations = await auth.api.listOrganizations({
      headers: new Headers({ cookie: cookieHeader }),
    });
    expect(organizations).toHaveLength(1);
  });

  it("still serves GET /get-session from the cache with 200 (accepted, D9)", async () => {
    expect((await getSession()).status).toBe(200);
  });
});

describe("single-org administration with a valid session", () => {
  it("refuses invite-member to an org admin whose global role is user", async () => {
    const orgAdmin = await createUser({ email: "orgadmin@a.example" });
    await prisma.member.create({
      data: { userId: orgAdmin.id, organizationId, role: "admin" },
    });
    cookieHeader = await warmCookieCache(await sessionTokenCookie(orgAdmin.id));

    const response = await invite();

    expect(response.status).toBe(403);
    expect(await prisma.invitation.count()).toBe(0);
  });

  it("lets a global admin invite members", async () => {
    expect((await invite()).status).toBe(200);
    expect(await prisma.invitation.count()).toBe(1);
  });
});
