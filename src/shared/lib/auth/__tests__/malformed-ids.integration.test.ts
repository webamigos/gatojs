import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { envOverrides } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
}));

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server-registry.generated")>();
  const realEnv = actual.env;
  return {
    ...actual,
    env: new Proxy(
      {},
      {
        get: (_target, key) =>
          typeof key === "string" && key in envOverrides
            ? envOverrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
  };
});
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

async function cookieFor(sessionId: string): Promise<string> {
  const session = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    session.token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return cookie.split(";")[0] ?? "";
}

function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("sign-up with a malformed invitation id on a real database", () => {
  it('AUTH_PUBLIC_SIGNUP=false and invitationId "x" → 403 invalid invitation, no user', async () => {
    envOverrides.AUTH_PUBLIC_SIGNUP = false;

    const response = await post("/sign-up/email", {
      name: "Jan",
      email: "jan@a.example",
      password: "password-123456",
      invitationId: "x",
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "INVITATION_INVALID",
      message: "The invitation is invalid or has expired",
    });
    expect(await prisma.user.count()).toBe(0);
  });

  it('AUTH_PUBLIC_SIGNUP=true and invitationId "x" → 403 invalid invitation, no user', async () => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    envOverrides.MULTI_ORG = true;

    const response = await post("/sign-up/email", {
      name: "Jan",
      email: "jan@a.example",
      password: "password-123456",
      invitationId: "x",
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "INVITATION_INVALID",
    });
    expect(await prisma.user.count()).toBe(0);
  });
});

describe("the malformed id guard on a real database", () => {
  it('a signed-in admin banning userId "user-1" gets 400 invalid-input in Polish', async () => {
    const admin = await createUser({ email: "admin@a.example", role: "admin" });
    const session = await createSession({
      userId: admin.id,
      activeOrganizationId: null,
    });

    const response = await post(
      "/admin/ban-user",
      { userId: "user-1" },
      { cookie: await cookieFor(session.id) },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "core.invalid-input",
      message: "Nieprawidłowe dane",
    });
  });

  it('a signed-in user setting organizationId "org-a" active gets 400 invalid-input in English for en', async () => {
    const user = await createUser({ email: "ala@a.example" });
    const session = await createSession({
      userId: user.id,
      activeOrganizationId: null,
    });

    const response = await post(
      "/organization/set-active",
      { organizationId: "org-a" },
      { cookie: `${await cookieFor(session.id)}; NEXT_LOCALE=en` },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "core.invalid-input",
      message: "Invalid data",
    });
  });

  it("a signed-in user setting a null organization passes the guard", async () => {
    envOverrides.MULTI_ORG = true;
    const user = await createUser({ email: "ala@a.example" });
    const session = await createSession({
      userId: user.id,
      activeOrganizationId: null,
    });

    const response = await post(
      "/organization/set-active",
      { organizationId: null },
      { cookie: await cookieFor(session.id) },
    );

    expect(response.status).toBe(200);
  });
});
