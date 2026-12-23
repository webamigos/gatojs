import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings, sentCodes } = vi.hoisted(() => ({
  settings: {},
  sentCodes: [] as string[],
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: settings,
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [
    (await import("better-auth/plugins")).twoFactor({
      issuer: "Own Project",
      otpOptions: {
        sendOTP: ({ otp }) => {
          sentCodes.push(otp);
        },
      },
    }),
  ],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { openAuthBrowser } from "@/test/integration/auth-browser";
import { createUser, resetDatabase } from "@/test/integration/database";
import {
  OLD_TRUST_RECORD,
  storeTrustedDevice,
  trustRecords,
} from "@/test/integration/trusted-device";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "Password-123";

function post(
  path: string,
  body: Record<string, unknown>,
  cookie = "",
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );
}

async function createPerson(email: string, password: string): Promise<string> {
  const { id } = await createUser({ email });
  await prisma.account.create({
    data: {
      userId: id,
      accountId: id,
      providerId: "credential",
      password: await hashPassword(password),
    },
  });
  return id;
}

function cookiesOf(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function signedInCookie(
  email: string,
  password: string,
): Promise<string> {
  const response = await post("/sign-in/email", { email, password });
  expect(response.status).toBe(200);
  return cookiesOf(response);
}

let annaId: string;
let cookie: string;

beforeEach(async () => {
  sentCodes.length = 0;
  await resetDatabase();
  annaId = await createPerson("anna@example.com", PASSWORD);
  cookie = await signedInCookie("anna@example.com", PASSWORD);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project with its own two-factor plugin and auth.twoFactor off", () => {
  it("signs in with a code the project sends", async () => {
    const enabled = await post(
      "/two-factor/enable",
      { password: PASSWORD, method: "otp" },
      cookie,
    );
    expect(enabled.status).toBe(200);
    await prisma.session.deleteMany();

    const challenge = await post("/sign-in/email", {
      email: "anna@example.com",
      password: PASSWORD,
    });
    expect(await challenge.clone().json()).toEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ["otp"],
    });

    const sent = await post("/two-factor/send-otp", {}, cookiesOf(challenge));
    expect(sent.status).toBe(200);
    expect(sentCodes).toHaveLength(1);

    const verified = await post(
      "/two-factor/verify-otp",
      { code: sentCodes[0] },
      cookiesOf(challenge),
    );
    expect(verified.status).toBe(200);
    expect(await prisma.session.count({ where: { userId: annaId } })).toBe(1);
  });

  it("answers the address for the app again", async () => {
    const enabled = await post(
      "/two-factor/enable",
      { password: PASSWORD },
      cookie,
    );
    expect(enabled.status).toBe(200);

    const response = await post(
      "/two-factor/get-totp-uri",
      { password: PASSWORD },
      cookie,
    );

    expect(response.status).toBe(200);
    expect((await response.json()).totpURI).toMatch(
      /^otpauth:\/\/totp\/[^/]+:anna%40example\.com\?/,
    );
  });

  it("still skips the code in a browser its plugin trusts, and renews the trust", async () => {
    const celina = await createPasswordUser({
      email: "celina@example.com",
      password: PASSWORD,
      factor: "on",
    });
    const browser = openAuthBrowser(auth.handler);
    const trusted = await storeTrustedDevice(celina.id);
    browser.setCookie(trusted.name, trusted.value);

    const response = await browser.post("/sign-in/email", {
      email: "celina@example.com",
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty("twoFactorRedirect");
    expect(await browser.signedInEmail()).toBe("celina@example.com");
    expect(await prisma.session.count({ where: { userId: celina.id } })).toBe(
      1,
    );
    const records = await trustRecords();
    expect(records).toHaveLength(1);
    expect(records).not.toContain(OLD_TRUST_RECORD);
  });

  it("leaves the flag of a new user to the project", async () => {
    await auth.api.createUser({
      body: {
        email: "nowa@example.com",
        name: "Nowa",
        password: PASSWORD,
        data: { twoFactorEnabled: true },
      },
    });

    expect(
      await prisma.user.findUniqueOrThrow({
        where: { email: "nowa@example.com" },
        select: { twoFactorEnabled: true },
      }),
    ).toEqual({ twoFactorEnabled: true });
  });
});
