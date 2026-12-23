import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings, stubProfile } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  stubProfile: {
    id: "stub-anna",
    email: "anna@example.com",
    name: "Anna",
    emailVerified: true,
  },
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
    (
      await import("@/test/integration/stub-social-provider")
    ).stubSocialProvider({ id: "stub", profile: stubProfile }),
  ],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { applyTwoFactorReset } from "@/features/users/services/commands/account-write";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const CELINA = "celina@example.com";
const PASSWORD = "Password-123";
const CODE_AT_NOW = "559145";
const REFUSED = {
  status: 302,
  page: "http://localhost:3000/sign-in",
  error: "SECOND_FACTOR_REQUIRED",
};

let annaId: string;
let basiaId: string;
let celinaId: string;

function landing(response: Response | null) {
  const location = new URL(
    response?.headers.get("location") ?? "",
    "http://localhost:3000",
  );
  return {
    status: response?.status,
    page: `${location.origin}${location.pathname}`,
    error: location.searchParams.get("error"),
  };
}

async function providersOf(userId: string): Promise<string[]> {
  const accounts = await prisma.account.findMany({
    where: { userId },
    select: { providerId: true },
    orderBy: { providerId: "asc" },
  });
  return accounts.map(({ providerId }) => providerId);
}

function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

async function signInWithProvider(): Promise<Response | null> {
  const { callback } = await signInThroughStub(auth.handler, {
    provider: "stub",
  });
  return callback;
}

async function linkProvider(browser: AuthBrowser): Promise<Response> {
  const started = await browser.post("/link-social", {
    provider: "stub",
    callbackURL: "/account",
    disableRedirect: true,
  });
  const { url } = (await started.json()) as { url: string };
  const state = new URL(url).searchParams.get("state") ?? "";
  return browser.get(
    `/callback/stub?code=stub-code&state=${encodeURIComponent(state)}`,
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  Object.assign(stubProfile, { id: "stub-anna", email: ANNA });
  await resetDatabase();
  annaId = (
    await createPasswordUser({ email: ANNA, password: PASSWORD, factor: "on" })
  ).id;
  basiaId = (
    await createPasswordUser({
      email: BASIA,
      password: PASSWORD,
      factor: "none",
    })
  ).id;
  celinaId = (
    await createPasswordUser({
      email: CELINA,
      password: PASSWORD,
      factor: "unconfirmed",
    })
  ).id;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a social sign-in with an account that is not linked yet", () => {
  it("of a user with the factor on is refused and links nothing", async () => {
    const callback = await signInWithProvider();

    expect(landing(callback)).toEqual(REFUSED);
    expect(await providersOf(annaId)).toEqual(["credential"]);
    expect(await sessionsOf(annaId)).toBe(0);
  });

  it("refused once leaves no linked account after an admin reset", async () => {
    expect(landing(await signInWithProvider())).toEqual(REFUSED);

    expect(
      await applyTwoFactorReset({ userId: annaId, actorIsSuperadmin: false }),
    ).toBe("applied");

    expect(await providersOf(annaId)).toEqual(["credential"]);
  });

  it("of a superadmin with the factor on keeps the refusal of superadmins", async () => {
    await prisma.user.update({
      where: { id: annaId },
      data: { role: "superadmin" },
    });

    const callback = await signInWithProvider();

    expect(landing(callback)).toEqual({
      status: 302,
      page: "http://localhost:3000/sign-in",
      error: "SOCIAL_SIGN_IN_NOT_ALLOWED",
    });
    expect(await providersOf(annaId)).toEqual(["credential"]);
  });

  it("of a user without the factor links the account and signs in", async () => {
    Object.assign(stubProfile, { id: "stub-basia", email: BASIA });

    const callback = await signInWithProvider();

    expect(landing(callback).error).toBeNull();
    expect(await providersOf(basiaId)).toEqual(["credential", "stub"]);
    expect(await sessionsOf(basiaId)).toBe(1);
  });

  it("of a user who never confirmed the first code links the account and signs in", async () => {
    Object.assign(stubProfile, { id: "stub-celina", email: CELINA });

    const callback = await signInWithProvider();

    expect(landing(callback).error).toBeNull();
    expect(await providersOf(celinaId)).toEqual(["credential", "stub"]);
    expect(await sessionsOf(celinaId)).toBe(1);
  });
});

describe("linking an account from a signed-in session", () => {
  it("still works with the factor on", async () => {
    const browser = openAuthBrowser(auth.handler);
    await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });
    await browser.post("/two-factor/verify-totp", { code: CODE_AT_NOW });
    expect(await browser.signedInEmail()).toBe(ANNA);

    const response = await linkProvider(browser);

    expect(landing(response)).toEqual({
      status: 302,
      page: "http://localhost:3000/account",
      error: null,
    });
    expect(await providersOf(annaId)).toEqual(["credential", "stub"]);
    expect(await sessionsOf(annaId)).toBe(1);
  });
});
