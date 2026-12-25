import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

const BAD = { cookieCategories: [], consentVersion: 1, consentMaxAgeDays: 0 };
const BAD_ASKING_FOR_TERMS = {
  ...BAD,
  signupTermsAcceptance: true,
  termsVersion: 3,
};

let closeApp: () => Promise<void> = async () => undefined;

async function registryWithLegalSignup(): Promise<Record<string, unknown>> {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { signupFields } = await import("@/features/legal/signup");
  const { signupHandler } = await import("@/features/legal/signup.server");
  const overrides: Record<string, unknown> = {
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: true,
  };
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
          typeof key === "string" && key in overrides
            ? overrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
    authPlugins: [],
    auditSinks: [],
    moduleSubscribers: [],
    signupFieldDefinitions: [{ module: "legal", value: signupFields }],
    signupHandlers: [{ module: "legal", value: signupHandler }],
  };
}

async function signUpWith(
  legalConfig: unknown,
  extraBody: Record<string, unknown>,
): Promise<Response> {
  vi.resetModules();
  vi.doMock("@/features/legal/legal.config", () => ({ legalConfig }));
  vi.doMock("@/server-registry.generated", registryWithLegalSignup);
  const { captureMail } = await import("@/shared/lib/mail/testing");
  const mailCapture = captureMail();
  const { auth } = await import("@/shared/lib/auth");
  const { prisma: appPrisma } = await import("@/shared/lib/prisma");
  closeApp = async () => {
    mailCapture.restore();
    if (appPrisma !== prisma) {
      await appPrisma.$disconnect();
    }
  };
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Ada",
        email: "ada@example.com",
        password: "Haslo-testowe-123!",
        ...extraBody,
      }),
    }),
  );
}

async function acceptanceCount(): Promise<number> {
  return prisma.legalTermsAcceptance.count();
}

beforeEach(async () => {
  await resetDatabase();
});

afterEach(async () => {
  await closeApp();
  closeApp = async () => undefined;
  vi.doUnmock("@/features/legal/legal.config");
  vi.doUnmock("@/server-registry.generated");
  vi.resetModules();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("password sign-up while the legal config is invalid", () => {
  it("is refused and stores nothing when the config asks for the terms and the box is ticked", async () => {
    const response = await signUpWith(BAD_ASKING_FOR_TERMS, {
      signupFields: { "legal.terms": 1 },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_HANDLER_FAILED",
    });
    expect(await prisma.user.count()).toBe(0);
    expect(await acceptanceCount()).toBe(0);
  });

  it("is refused when the config asks for the terms and the request does not mention them", async () => {
    const response = await signUpWith(BAD_ASKING_FOR_TERMS, {});

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "legal.terms",
    });
    expect(await prisma.user.count()).toBe(0);
    expect(await acceptanceCount()).toBe(0);
  });

  it("works without an acceptance when the config does not ask for the terms", async () => {
    const response = await signUpWith(BAD, {});

    expect(response.status).toBe(200);
    expect(await prisma.user.count()).toBe(1);
    expect(await acceptanceCount()).toBe(0);
  });
});
