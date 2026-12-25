import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { hashPassword } from "better-auth/crypto";

import type { SignupHandlerInput } from "@/shared/lib/auth/signup-handlers";
import type { MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "Haslo-testowe-123!";

const BAD = { cookieCategories: [], consentVersion: 1, consentMaxAgeDays: 0 };
const BAD_ASKING_FOR_TERMS = {
  ...BAD,
  signupTermsAcceptance: true,
  termsVersion: 3,
};
const TICKED = { "legal.terms": 1 };
const REFUSED = {
  status: 400,
  body: {
    code: "SIGNUP_HANDLER_FAILED",
    message: "We could not finish creating your account. Try again.",
  },
};

interface App {
  mail: MailCapture;
  handlerCalls: SignupHandlerInput[];
  post: (path: string, body: unknown) => Promise<Response>;
}

let closeApp: () => Promise<void> = async () => undefined;

async function registry(
  handlerCalls: SignupHandlerInput[],
): Promise<Record<string, unknown>> {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { signupFields } = await import("@/features/legal/signup");
  const { signupHandler } = await import("@/features/legal/signup.server");
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  const overrides: Record<string, unknown> = {
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: true,
  };
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: { auth: { emailVerification: "required" } },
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
    signupFieldDefinitions: [{ module: "legal", value: signupFields }],
    signupHandlers: [
      {
        module: "legal",
        value: async (input: SignupHandlerInput) => {
          handlerCalls.push(input);
          await signupHandler(input);
        },
      },
    ],
  };
}

async function startApp(legalConfig: unknown): Promise<App> {
  const handlerCalls: SignupHandlerInput[] = [];
  vi.resetModules();
  vi.doMock("@/features/legal/legal.config", () => ({ legalConfig }));
  vi.doMock("@/server-registry.generated", () => registry(handlerCalls));
  const { captureMail } = await import("@/shared/lib/mail/testing");
  const mail = captureMail();
  const { auth } = await import("@/shared/lib/auth");
  const { prisma: appPrisma } = await import("@/shared/lib/prisma");
  closeApp = async () => {
    mail.restore();
    if (appPrisma !== prisma) {
      await appPrisma.$disconnect();
    }
  };
  return {
    mail,
    handlerCalls,
    post: (path, body) =>
      auth.handler(
        new Request(`${ORIGIN}/api/auth${path}`, {
          method: "POST",
          headers: { origin: ORIGIN, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      ),
  };
}

async function registerWithPassword(email: string): Promise<void> {
  const { id } = await createUser({ email });
  await prisma.account.create({
    data: {
      userId: id,
      accountId: id,
      providerId: "credential",
      password: await hashPassword(PASSWORD),
    },
  });
}

async function signUp(
  app: App,
  email: string,
): Promise<{ status: number; body: unknown }> {
  const response = await app.post("/sign-up/email", {
    name: "Ada",
    email,
    password: PASSWORD,
    signupFields: TICKED,
  });
  return { status: response.status, body: await response.json() };
}

beforeEach(async () => {
  await resetDatabase();
  await registerWithPassword("taken@example.com");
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

describe("password sign-up while the terms cannot be accepted", () => {
  it.each([
    ["a new address", "new@example.com"],
    ["a registered address", "taken@example.com"],
  ])(
    "refuses %s with the same answer, without a user, a handler call or a mail",
    async (_name, email) => {
      const app = await startApp(BAD_ASKING_FOR_TERMS);

      const answer = await signUp(app, email);

      expect(answer).toStrictEqual(REFUSED);
      expect(app.handlerCalls).toEqual([]);
      expect(app.mail.sent).toEqual([]);
      expect(
        await prisma.user.findMany({ select: { email: true } }),
      ).toStrictEqual([{ email: "taken@example.com" }]);
      expect(await prisma.organization.count()).toBe(0);
      expect(await prisma.legalTermsAcceptance.count()).toBe(0);
    },
  );

  it("creates the user and sends one verification mail when the same invalid config does not ask for the terms", async () => {
    const app = await startApp(BAD);

    const response = await app.post("/sign-up/email", {
      name: "Ada",
      email: "new@example.com",
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(app.handlerCalls).toHaveLength(1);
    expect(app.mail.sent.map(({ to }) => to)).toEqual(["new@example.com"]);
    expect(await prisma.user.count()).toBe(2);
  });
});

describe("social sign-in while the terms cannot be accepted", () => {
  const START = {
    provider: "stub",
    callbackURL: "/dashboard",
    disableRedirect: true,
  };

  it("refuses a sign-up request before the redirect to the provider", async () => {
    const app = await startApp(BAD_ASKING_FOR_TERMS);

    const response = await app.post("/sign-in/social", {
      ...START,
      requestSignUp: true,
      additionalData: { signupFields: TICKED },
    });

    expect({
      status: response.status,
      body: await response.json(),
    }).toStrictEqual(REFUSED);
    expect(response.headers.get("location")).toBeNull();
    expect(await prisma.verification.count()).toBe(0);
    expect(await prisma.user.count()).toBe(1);
  });

  it("still starts a plain sign-in for people who have an account", async () => {
    const app = await startApp(BAD_ASKING_FOR_TERMS);

    const response = await app.post("/sign-in/social", START);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      url: expect.stringContaining("https://stub-provider.invalid/authorize"),
    });
  });
});
