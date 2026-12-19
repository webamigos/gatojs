import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { envOverrides } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  const { enabledModuleEntries } =
    await import("@/shared/lib/modules/gato-config");
  const { signupFields } = await import("@/test/fixtures/signup-module/signup");
  const { signupHandler } =
    await import("@/test/fixtures/signup-module/signup.server");
  const gatoConfig = { modules: { fixture: { enabled: false } } };
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig,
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
      stubSocialProvider({
        id: "stub",
        profile: {
          id: "stub-account-1",
          email: "social@example.com",
          name: "Social",
          emailVerified: true,
        },
      }),
    ],
    auditSinks: [],
    moduleSubscribers: [],
    signupFieldDefinitions: enabledModuleEntries(
      [{ module: "fixture", value: signupFields }],
      gatoConfig,
    ),
    signupHandlers: enabledModuleEntries(
      [{ module: "fixture", value: signupHandler }],
      gatoConfig,
    ),
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { fixtureSignupRecorder } from "@/test/fixtures/signup-module/signup.server";
import { resetDatabase } from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

function post(path: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function signUp(signupFields?: unknown): Promise<Response> {
  return post("/sign-up/email", {
    name: "Ada",
    email: "ada@example.com",
    password: "Haslo-testowe-123!",
    ...(signupFields === undefined ? {} : { signupFields }),
  });
}

beforeEach(async () => {
  envOverrides.AUTH_PUBLIC_SIGNUP = true;
  envOverrides.MULTI_ORG = true;
  fixtureSignupRecorder.calls.length = 0;
  fixtureSignupRecorder.onCall = null;
  mailCapture.clear();
  await resetDatabase();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("sign-up fields of a disabled module", () => {
  it("the fixture ids are refused as unknown", async () => {
    const response = await signUp({
      "fixture.company": "Acme",
      "fixture.terms": 2,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "fixture.company",
    });
    expect(await prisma.user.count()).toBe(0);
  });

  it("a sign-up without fields succeeds and the disabled module's handler is not called", async () => {
    const response = await signUp();

    expect(response.status).toBe(200);
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(1);
    expect(fixtureSignupRecorder.calls).toEqual([]);
  });

  it("a social sign-up with requestSignUp and no fields gets the provider URL and no handler runs", async () => {
    const start = await post("/sign-in/social", {
      provider: "stub",
      callbackURL: "/dashboard",
      disableRedirect: true,
      requestSignUp: true,
    });

    expect(start.status).toBe(200);
    const body = (await start.json()) as { url?: string };
    expect(body.url).toContain("stub-provider.invalid");
    expect(fixtureSignupRecorder.calls).toEqual([]);
  });
});
