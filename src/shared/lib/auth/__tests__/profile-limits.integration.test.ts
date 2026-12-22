import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.hoisted(() => {
  process.env.AUTH_PUBLIC_SIGNUP = "true";
});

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

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { UserProfileRuleError } from "@/shared/lib/auth/user-profile-prisma-extension";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const NAME_OF_101 = "a".repeat(101);
const NAME_OF_150 = "s".repeat(150);
const NAME_ERROR = "user.name breaks the profile rules";
const IMAGE_ERROR = "user.image breaks the profile rules";

type Ids = { id: string };

let world: {
  ann: Ids;
  other: Ids;
  superadmin: Ids;
  orgA: string;
  orgB: string;
};

function cookieFor(token: string): Promise<string> {
  return serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  ).then((signed) => signed.split(";")[0] ?? "");
}

async function ownHeaders(userId: string, organizationId: string) {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  return new Headers({ cookie: await cookieFor(token) });
}

async function impersonatedHeaders(userId: string, actorId: string) {
  const token = `token-impersonated-${userId}`;
  await prisma.session.create({
    data: {
      userId,
      token,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      activeOrganizationId: world.orgA,
      impersonatedBy: actorId,
    },
  });
  return new Headers({ cookie: await cookieFor(token) });
}

async function post(path: string, headers: Headers, body: unknown) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", ORIGIN);
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  );
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

async function profileOf(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, image: true },
  });
}

async function storeLongName(userId: string): Promise<void> {
  await prisma.$executeRaw`UPDATE "users" SET "name" = ${NAME_OF_150} WHERE "id" = ${userId}::uuid`;
}

async function expectRefused(
  promise: Promise<unknown>,
  message: string,
): Promise<void> {
  const error = await rejection(promise);
  expect(error).toBeInstanceOf(UserProfileRuleError);
  expect(error).toMatchObject({ name: "UserProfileRuleError", message });
  expect((error as Error).message).not.toContain(NAME_OF_101);
}

beforeEach(async () => {
  await resetDatabase();
  mailCapture.clear();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const ann = await createUser({ email: "ann@a.example" });
  const other = await createUser({ email: "other@b.example" });
  await prisma.user.update({ where: { id: ann.id }, data: { name: "Ann" } });
  await prisma.user.update({ where: { id: other.id }, data: { name: "Olga" } });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: ann.id, role: "member" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: other.id, role: "member" }],
  });
  world = { ann, other, superadmin, orgA: orgA.id, orgB: orgB.id };
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("POST /api/auth/sign-up/email name limit", () => {
  it("refuses a 101-character name with 400 INVALID_NAME and creates no user", async () => {
    const response = await post("/sign-up/email", new Headers(), {
      name: NAME_OF_101,
      email: "long@a.example",
      password: "password123",
    });

    expect(response.status).toBe(400);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ code: "INVALID_NAME" });
    expect(text).not.toContain(NAME_OF_101);
    expect(
      await prisma.user.count({ where: { email: "long@a.example" } }),
    ).toBe(0);
  });

  it("creates a user with the trimmed name for a valid sign-up", async () => {
    const response = await post("/sign-up/email", new Headers(), {
      name: "  Anna  ",
      email: "anna@a.example",
      password: "password123",
    });

    expect(response.status).toBe(200);
    const row = await prisma.user.findUniqueOrThrow({
      where: { email: "anna@a.example" },
      select: { name: true },
    });
    expect(row).toEqual({ name: "Anna" });
  });
});

describe("auth.api.updateUser profile limits", () => {
  it("refuses a 101-character name with INVALID_NAME and keeps Ann", async () => {
    const headers = await ownHeaders(world.ann.id, world.orgA);

    const error = await rejection(
      auth.api.updateUser({ body: { name: NAME_OF_101 }, headers }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_NAME" },
    });
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("refuses a javascript image with INVALID_IMAGE and keeps the image", async () => {
    const headers = await ownHeaders(world.ann.id, world.orgA);

    const error = await rejection(
      auth.api.updateUser({ body: { image: "javascript:alert(1)" }, headers }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_IMAGE" },
    });
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("stores the trimmed name", async () => {
    const headers = await ownHeaders(world.ann.id, world.orgA);

    await auth.api.updateUser({ body: { name: "  Anna  " }, headers });

    expect(await profileOf(world.ann.id)).toEqual({
      name: "Anna",
      image: null,
    });
  });

  it("renames only the caller, never a user of another organization", async () => {
    const headers = await ownHeaders(world.ann.id, world.orgA);

    await auth.api.updateUser({ body: { name: "Anna" }, headers });

    expect(await profileOf(world.other.id)).toEqual({
      name: "Olga",
      image: null,
    });
  });

  it("refuses a 101-character name over HTTP with 403 ACCOUNT_PAGE_ONLY, before the limits", async () => {
    const headers = await ownHeaders(world.ann.id, world.orgA);

    const response = await post("/update-user", headers, { name: NAME_OF_101 });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ACCOUNT_PAGE_ONLY" });
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });
});

describe("auth.api.updateUser while impersonating", () => {
  it("allows renaming to a valid name", async () => {
    const headers = await impersonatedHeaders(
      world.ann.id,
      world.superadmin.id,
    );

    const result = await auth.api.updateUser({
      body: { name: "Anna" },
      headers,
    });

    expect(result).toEqual({ status: true });
    expect(await profileOf(world.ann.id)).toEqual({
      name: "Anna",
      image: null,
    });
  });

  it("refuses a 101-character name with INVALID_NAME", async () => {
    const headers = await impersonatedHeaders(
      world.ann.id,
      world.superadmin.id,
    );

    const error = await rejection(
      auth.api.updateUser({ body: { name: NAME_OF_101 }, headers }),
    );

    expect(error).toMatchObject({
      statusCode: 400,
      body: { code: "INVALID_NAME" },
    });
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("refuses a javascript image with INVALID_IMAGE", async () => {
    const headers = await impersonatedHeaders(
      world.ann.id,
      world.superadmin.id,
    );

    const error = await rejection(
      auth.api.updateUser({ body: { image: "javascript:alert(1)" }, headers }),
    );

    expect(error).toMatchObject({
      statusCode: 400,
      body: { code: "INVALID_IMAGE" },
    });
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });
});

describe("Prisma backstop on User writes", () => {
  it("refuses update with a 101-character name and keeps the row", async () => {
    await expectRefused(
      prisma.user.update({
        where: { id: world.ann.id },
        data: { name: NAME_OF_101 },
      }),
      NAME_ERROR,
    );
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("refuses the set form", async () => {
    await expectRefused(
      prisma.user.update({
        where: { id: world.ann.id },
        data: { name: { set: NAME_OF_101 } },
      }),
      NAME_ERROR,
    );
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("refuses updateMany and updateManyAndReturn", async () => {
    await expectRefused(
      prisma.user.updateMany({
        where: { id: world.ann.id },
        data: { name: NAME_OF_101 },
      }),
      NAME_ERROR,
    );
    await expectRefused(
      prisma.user.updateManyAndReturn({
        where: { id: world.ann.id },
        data: { name: NAME_OF_101 },
      }),
      NAME_ERROR,
    );
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("refuses upsert with a bad create name and with a bad update name", async () => {
    await expectRefused(
      prisma.user.upsert({
        where: { email: "fresh@a.example" },
        create: { name: NAME_OF_101, email: "fresh@a.example" },
        update: {},
      }),
      NAME_ERROR,
    );
    await expectRefused(
      prisma.user.upsert({
        where: { email: "ann@a.example" },
        create: { name: "Ann", email: "ann@a.example" },
        update: { name: NAME_OF_101 },
      }),
      NAME_ERROR,
    );
    expect(
      await prisma.user.count({ where: { email: "fresh@a.example" } }),
    ).toBe(0);
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("refuses create with an http image and creates nothing", async () => {
    await expectRefused(
      prisma.user.create({
        data: { name: "Ivo", email: "ivo@a.example", image: "http://x" },
      }),
      IMAGE_ERROR,
    );
    expect(await prisma.user.count({ where: { email: "ivo@a.example" } })).toBe(
      0,
    );
  });

  it("refuses createMany with one bad row among two and creates no row", async () => {
    await expectRefused(
      prisma.user.createMany({
        data: [
          { name: "Good", email: "good@a.example" },
          { name: NAME_OF_101, email: "bad@a.example" },
        ],
      }),
      NAME_ERROR,
    );
    expect(
      await prisma.user.count({
        where: { email: { in: ["good@a.example", "bad@a.example"] } },
      }),
    ).toBe(0);
  });

  it("lets a write that does not touch the name through on a row with a stored 150-character name", async () => {
    await storeLongName(world.ann.id);

    await prisma.user.update({
      where: { id: world.ann.id },
      data: { banned: true },
    });

    const row = await prisma.user.findUniqueOrThrow({
      where: { id: world.ann.id },
      select: { name: true, banned: true },
    });
    expect(row).toEqual({ name: NAME_OF_150, banned: true });
  });
});

describe("Prisma backstop on nested writes that reach User", () => {
  async function annSession(): Promise<string> {
    const session = await createSession({
      userId: world.ann.id,
      activeOrganizationId: world.orgA,
    });
    return session.id;
  }

  it("refuses session.update with a nested user update and keeps the name", async () => {
    const sessionId = await annSession();

    await expectRefused(
      prisma.session.update({
        where: { id: sessionId },
        data: { user: { update: { name: NAME_OF_101 } } },
      }),
      NAME_ERROR,
    );
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("refuses the nested data form and keeps the name", async () => {
    const sessionId = await annSession();

    await expectRefused(
      prisma.session.update({
        where: { id: sessionId },
        data: { user: { update: { data: { name: NAME_OF_101 } } } },
      }),
      NAME_ERROR,
    );
    expect(await profileOf(world.ann.id)).toEqual({ name: "Ann", image: null });
  });

  it("refuses account.create with a nested user create and creates neither row", async () => {
    await expectRefused(
      prisma.account.create({
        data: {
          accountId: "nested-account",
          providerId: "credential",
          user: { create: { name: NAME_OF_101, email: "n@example.com" } },
        },
      }),
      NAME_ERROR,
    );
    expect(await prisma.user.count({ where: { email: "n@example.com" } })).toBe(
      0,
    );
    expect(
      await prisma.account.count({ where: { accountId: "nested-account" } }),
    ).toBe(0);
  });

  it("accepts a nested user update with a valid name", async () => {
    const sessionId = await annSession();

    await prisma.session.update({
      where: { id: sessionId },
      data: { user: { update: { name: "Anna" } } },
    });

    expect(await profileOf(world.ann.id)).toEqual({
      name: "Anna",
      image: null,
    });
  });

  it("lets a session update through for a user whose stored name has 150 characters", async () => {
    await storeLongName(world.ann.id);
    const sessionId = await annSession();
    const expiresAt = new Date("2031-05-06T07:08:09.000Z");

    await prisma.session.update({
      where: { id: sessionId },
      data: { expiresAt },
    });

    const session = await prisma.session.findUniqueOrThrow({
      where: { id: sessionId },
      select: { expiresAt: true },
    });
    expect(session.expiresAt.toISOString()).toBe("2031-05-06T07:08:09.000Z");
    expect(await profileOf(world.ann.id)).toEqual({
      name: NAME_OF_150,
      image: null,
    });
  });

  it("leaves the other organization's user untouched when a nested write is refused", async () => {
    const sessionId = await annSession();

    await expectRefused(
      prisma.session.update({
        where: { id: sessionId },
        data: { user: { update: { name: NAME_OF_101 } } },
      }),
      NAME_ERROR,
    );
    expect(await profileOf(world.other.id)).toEqual({
      name: "Olga",
      image: null,
    });
  });
});
