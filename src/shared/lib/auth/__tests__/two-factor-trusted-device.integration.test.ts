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

const { settings } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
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
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import {
  OLD_TRUST_RECORD,
  storeTrustedDevice,
  trustRecords,
} from "@/test/integration/trusted-device";
import {
  storeVerifications,
  verificationIdentifiers,
} from "@/test/integration/two-factor-rows";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const PASSWORD = "Password-123";
const CODE_AT_NOW = "559145";

let annaId: string;
let browser: AuthBrowser;

function signIn(): Promise<Response> {
  return browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });
}

function issuedTrustCookies(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .filter((entry) => /^[^=]*trust_device=[^;]/.test(entry));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const anna = await createPasswordUser({
    email: ANNA,
    password: PASSWORD,
    factor: "on",
  });
  annaId = anna.id;
  browser = openAuthBrowser(auth.handler);
  const cookie = await storeTrustedDevice(annaId);
  browser.setCookie(cookie.name, cookie.value);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a browser trusted by an earlier plugin, with auth.twoFactor on", () => {
  it("is asked for the code and gets no session and no new trust record", async () => {
    const response = await signIn();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ["totp"],
    });
    expect(await browser.signedInEmail()).toBeNull();
    expect(await prisma.session.count({ where: { userId: annaId } })).toBe(0);
    expect(issuedTrustCookies(response)).toEqual([]);
    expect(
      (await trustRecords()).filter(
        (identifier) => identifier !== OLD_TRUST_RECORD,
      ),
    ).toEqual([]);
  });

  it("signs in with the code and is asked again the next time", async () => {
    await signIn();
    const accepted = await browser.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });
    expect(accepted.status).toBe(200);
    expect(await browser.signedInEmail()).toBe(ANNA);
    expect(issuedTrustCookies(accepted)).toEqual([]);

    expect(await (await signIn()).json()).toEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ["totp"],
    });
    expect(await browser.signedInEmail()).toBeNull();
  });
});

describe("the records a password sign-in forgets", () => {
  const OTHER_ROWS = ["email-code-row", "trust-device-of-another-browser"];

  async function rowsLeftAfterSignIn(): Promise<string[]> {
    expect((await signIn()).status).toBe(200);
    return (await verificationIdentifiers()).filter(
      (identifier) => !identifier.startsWith("2fa-"),
    );
  }

  async function presentTrustValue(value: string): Promise<void> {
    const { secret, createAuthCookie } = await auth.$context;
    const { name } = createAuthCookie("trust_device");
    const cookie = await serializeSignedCookie(name, value, secret);
    browser.setCookie(name, cookie.slice(name.length + 1).split(";")[0] ?? "");
  }

  beforeEach(async () => {
    await storeVerifications(
      OTHER_ROWS.map((identifier) => ({ identifier, value: annaId })),
    );
  });

  it("are the one of this browser only", async () => {
    expect(await rowsLeftAfterSignIn()).toEqual(OTHER_ROWS);
  });

  it("are none without a trusted-device cookie", async () => {
    browser = openAuthBrowser(auth.handler);

    expect(await rowsLeftAfterSignIn()).toEqual([
      "email-code-row",
      OLD_TRUST_RECORD,
      "trust-device-of-another-browser",
    ]);
  });

  it.each(["token!email-code-row", "token"])(
    "are none when the cookie holds %s, which names no trust record",
    async (value) => {
      await presentTrustValue(value);

      expect(await rowsLeftAfterSignIn()).toEqual([
        "email-code-row",
        OLD_TRUST_RECORD,
        "trust-device-of-another-browser",
      ]);
    },
  );
});
