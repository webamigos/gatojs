import { hashPassword } from "better-auth/crypto";
import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { requestState, cookieJar, intlState } = vi.hoisted(() => ({
  requestState: { headers: new Headers() },
  cookieJar: new Map<string, string>(),
  intlState: {
    locale: "en" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
}));

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string) => {
      cookieJar.set(name, value);
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  })),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { changePasswordCommand } from "../change-password-command";

const SESSION_COOKIE = "better-auth.session_token";
const OLD_PASSWORD = "old-password-123";
const NEW_PASSWORD = "brand-new-password-1";
const BYSTANDER_PASSWORD = "bystander-password-9";

let world: {
  user: { id: string; email: string };
  bystander: { id: string; email: string };
  sessionAHeaders: Headers;
  sessionBHeaders: Headers;
  bystanderHeaders: Headers;
};

async function cookieHeadersFor(sessionId: string): Promise<Headers> {
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    SESSION_COOKIE,
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function browserHeadersAfterTheCall(): Headers {
  const forwarded = cookieJar.get(SESSION_COOKIE);
  if (forwarded === undefined) {
    return world.sessionAHeaders;
  }
  return new Headers({ cookie: `${SESSION_COOKIE}=${forwarded}` });
}

async function signedInEmail(headers: Headers): Promise<string | null> {
  const session = await auth.api.getSession({
    headers,
    query: { disableCookieCache: true },
  });
  return session?.user.email ?? null;
}

async function signInStatus(email: string, password: string) {
  const response = await auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({ email, password }),
    }),
  );
  return response.status;
}

async function addCredential(userId: string, password: string) {
  await prisma.account.create({
    data: {
      userId,
      accountId: userId,
      providerId: "credential",
      password: await hashPassword(password),
    },
  });
}

async function changePasswordFrom(
  headers: Headers,
  currentPassword: string,
  newPassword: string,
) {
  requestState.headers = headers;
  return changePasswordCommand(currentPassword, newPassword);
}

beforeEach(async () => {
  await resetDatabase();
  cookieJar.clear();
  intlState.locale = "en";
  intlState.failTranslations = false;
  const user = await createUser({ email: "user@a.example" });
  const bystander = await createUser({ email: "bystander@a.example" });
  await addCredential(user.id, OLD_PASSWORD);
  await addCredential(bystander.id, BYSTANDER_PASSWORD);
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: user.id, role: "member" },
      { userId: bystander.id, role: "owner" },
    ],
  });
  const sessionA = await createSession({
    userId: user.id,
    activeOrganizationId: org.id,
  });
  const sessionB = await createSession({
    userId: user.id,
    activeOrganizationId: org.id,
  });
  const bystanderSession = await createSession({
    userId: bystander.id,
    activeOrganizationId: org.id,
  });
  world = {
    user,
    bystander,
    sessionAHeaders: await cookieHeadersFor(sessionA.id),
    sessionBHeaders: await cookieHeadersFor(sessionB.id),
    bystanderHeaders: await cookieHeadersFor(bystanderSession.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("changing the password while signed in", () => {
  it("signs out the user's other session", async () => {
    expect(await signedInEmail(world.sessionBHeaders)).toBe("user@a.example");

    const result = await changePasswordFrom(
      world.sessionAHeaders,
      OLD_PASSWORD,
      NEW_PASSWORD,
    );

    expect(result).toEqual({ success: true });
    expect(await signedInEmail(world.sessionBHeaders)).toBe(null);
  });

  it("keeps the browser that changed the password signed in", async () => {
    await changePasswordFrom(world.sessionAHeaders, OLD_PASSWORD, NEW_PASSWORD);

    expect(await signedInEmail(browserHeadersAfterTheCall())).toBe(
      "user@a.example",
    );
  });

  it("leaves the user with exactly one session, the caller's", async () => {
    await changePasswordFrom(world.sessionAHeaders, OLD_PASSWORD, NEW_PASSWORD);

    expect(
      await prisma.session.count({ where: { userId: world.user.id } }),
    ).toBe(1);
  });

  it("rejects the old password and accepts the new one at sign-in", async () => {
    await changePasswordFrom(world.sessionAHeaders, OLD_PASSWORD, NEW_PASSWORD);

    expect(await signInStatus("user@a.example", OLD_PASSWORD)).toBe(401);
    expect(await signInStatus("user@a.example", NEW_PASSWORD)).toBe(200);
  });

  it("leaves another user's session signed in", async () => {
    await changePasswordFrom(world.sessionAHeaders, OLD_PASSWORD, NEW_PASSWORD);

    expect(await signedInEmail(world.bystanderHeaders)).toBe(
      "bystander@a.example",
    );
    expect(
      await prisma.session.count({ where: { userId: world.bystander.id } }),
    ).toBe(1);
  });

  it("a wrong current password fails and signs out no session", async () => {
    const result = await changePasswordFrom(
      world.sessionAHeaders,
      "not-the-password-0",
      NEW_PASSWORD,
    );

    expect(result).toEqual({
      success: false,
      code: "auth.password-change-failed",
      error: "Could not change the password. Check your current password.",
    });
    expect(await signedInEmail(world.sessionAHeaders)).toBe("user@a.example");
    expect(await signedInEmail(world.sessionBHeaders)).toBe("user@a.example");
    expect(await signInStatus("user@a.example", OLD_PASSWORD)).toBe(200);
  });

  it("a request without a session fails and signs out no session", async () => {
    const result = await changePasswordFrom(
      new Headers(),
      OLD_PASSWORD,
      NEW_PASSWORD,
    );

    expect(result).toEqual({
      success: false,
      code: "core.session-expired",
      error: "Your session has expired. Sign in again.",
    });
    expect(await signedInEmail(world.sessionAHeaders)).toBe("user@a.example");
    expect(await signedInEmail(world.sessionBHeaders)).toBe("user@a.example");
    expect(
      await prisma.session.count({ where: { userId: world.user.id } }),
    ).toBe(2);
  });

  it("another user's session cannot change this user's password", async () => {
    const result = await changePasswordFrom(
      world.bystanderHeaders,
      OLD_PASSWORD,
      NEW_PASSWORD,
    );

    expect(result).toMatchObject({
      success: false,
      code: "auth.password-change-failed",
    });
    expect(await signedInEmail(world.sessionBHeaders)).toBe("user@a.example");
    expect(await signInStatus("user@a.example", OLD_PASSWORD)).toBe(200);
  });

  it("changing the password twice in a row keeps the caller signed in and needs the newer password the second time", async () => {
    await changePasswordFrom(world.sessionAHeaders, OLD_PASSWORD, NEW_PASSWORD);
    const second = await changePasswordFrom(
      browserHeadersAfterTheCall(),
      NEW_PASSWORD,
      "third-password-777",
    );

    expect(second).toEqual({ success: true });
    expect(await signedInEmail(browserHeadersAfterTheCall())).toBe(
      "user@a.example",
    );
    expect(await signInStatus("user@a.example", NEW_PASSWORD)).toBe(401);
  });
});
