import { hashPassword } from "better-auth/crypto";
import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { requestState, cookieJar, intlState, settings } = vi.hoisted(() => ({
  settings: { auth: { magicLink: true, password: { enabled: false } } },
  requestState: { headers: new Headers() },
  cookieJar: new Map<string, string>(),
  intlState: {
    locale: "en" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  gatoConfig: settings,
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
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { changePasswordCommand } from "../change-password-command";

const SESSION_COOKIE = "better-auth.session_token";

let world: {
  userId: string;
  storedHash: string;
  callerHeaders: Headers;
  otherHeaders: Headers;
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

async function signedInEmail(headers: Headers): Promise<string | null> {
  const session = await auth.api.getSession({
    headers,
    query: { disableCookieCache: true },
  });
  return session?.user.email ?? null;
}

async function storedPassword(): Promise<string | null> {
  const account = await prisma.account.findFirstOrThrow({
    where: { userId: world.userId, providerId: "credential" },
    select: { password: true },
  });
  return account.password;
}

beforeEach(async () => {
  await resetDatabase();
  cookieJar.clear();
  intlState.locale = "en";
  const user = await createUser({ email: "known@example.com" });
  const storedHash = await hashPassword("Password-123");
  await prisma.account.create({
    data: {
      userId: user.id,
      accountId: user.id,
      providerId: "credential",
      password: storedHash,
    },
  });
  const caller = await createSession({
    userId: user.id,
    activeOrganizationId: null,
  });
  const other = await createSession({
    userId: user.id,
    activeOrganizationId: null,
  });
  world = {
    userId: user.id,
    storedHash,
    callerHeaders: await cookieHeadersFor(caller.id),
    otherHeaders: await cookieHeadersFor(other.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("changing the password with passwords turned off", () => {
  it.each([
    ["pl", "Logowanie hasłem jest wyłączone. Użyj linku do logowania."],
    ["en", "Password sign-in is turned off. Use a sign-in link."],
  ] as const)(
    "a signed-in user is refused in %s; the hash and both sessions stay",
    async (locale, error) => {
      intlState.locale = locale;
      requestState.headers = world.callerHeaders;

      const result = await changePasswordCommand(
        "Password-123",
        "New-password-123",
      );

      expect(result).toEqual({
        success: false,
        code: "auth.password-sign-in-disabled",
        error,
      });
      expect(await storedPassword()).toBe(world.storedHash);
      expect(await signedInEmail(world.callerHeaders)).toBe(
        "known@example.com",
      );
      expect(await signedInEmail(world.otherHeaders)).toBe("known@example.com");
      expect(cookieJar.size).toBe(0);
    },
  );

  it("a request without a session still gets session-expired and changes nothing", async () => {
    requestState.headers = new Headers();

    const result = await changePasswordCommand(
      "Password-123",
      "New-password-123",
    );

    expect(result).toEqual({
      success: false,
      code: "core.session-expired",
      error: "Your session has expired. Sign in again.",
    });
    expect(await storedPassword()).toBe(world.storedHash);
    expect(await prisma.session.count()).toBe(2);
  });
});
