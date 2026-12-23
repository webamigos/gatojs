import { APIError } from "better-auth/api";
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
import { createPasswordUser } from "@/test/integration/two-factor-user";

const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const PASSWORD = "Password-123";

let anna: { id: string; passwordAccountId: string };
let basia: { id: string; passwordAccountId: string };
let browser: AuthBrowser;

async function linkSocial(userId: string, accountId: string): Promise<string> {
  const { id } = await prisma.account.create({
    data: { userId, providerId: "stub", accountId },
    select: { id: true },
  });
  return id;
}

async function providersOf(userId: string): Promise<string[]> {
  const accounts = await prisma.account.findMany({
    where: { userId },
    select: { providerId: true },
    orderBy: { providerId: "asc" },
  });
  return accounts.map((account) => account.providerId);
}

async function signedHeaders(token: string): Promise<Headers> {
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function annaHeaders(): Promise<Headers> {
  const { token } = await prisma.session.findFirstOrThrow({
    where: { userId: anna.id },
    select: { token: true },
  });
  return signedHeaders(token);
}

function unlinkFromServer(headers: Headers): Promise<unknown> {
  return auth.api
    .unlinkAccount({ body: { accountId: anna.passwordAccountId }, headers })
    .then(
      () => null,
      (reason: unknown) => reason,
    );
}

async function signInAnna(): Promise<void> {
  await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });
  await browser.post("/two-factor/verify-totp", { code: "559145" });
  expect(await browser.signedInEmail()).toBe(ANNA);
}

async function signInBasia(): Promise<void> {
  await browser.post("/sign-in/email", { email: BASIA, password: PASSWORD });
  expect(await browser.signedInEmail()).toBe(BASIA);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-15T10:00:00.000Z"));
  await resetDatabase();
  anna = await createPasswordUser({
    email: ANNA,
    password: PASSWORD,
    factor: "on",
  });
  basia = await createPasswordUser({
    email: BASIA,
    password: PASSWORD,
    factor: "none",
  });
  browser = openAuthBrowser(auth.handler);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /unlink-account with the factor on", () => {
  it("keeps the password and answers 403 TWO_FACTOR_NEEDS_PASSWORD", async () => {
    await linkSocial(anna.id, "stub-anna");
    await signInAnna();

    const response = await browser.post("/unlink-account", {
      accountId: anna.passwordAccountId,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      code: "TWO_FACTOR_NEEDS_PASSWORD",
      message: "Turn off two-factor authentication first",
    });
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
  });

  it("keeps the password on a call from the server with her cookies", async () => {
    await linkSocial(anna.id, "stub-anna");
    await signInAnna();

    const error = await unlinkFromServer(await annaHeaders());

    expect(error).toBeInstanceOf(APIError);
    expect(error).toMatchObject({
      statusCode: 403,
      body: { code: "TWO_FACTOR_NEEDS_PASSWORD" },
    });
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
  });

  it("answers 401 SESSION_EXPIRED to a call from the server without a session", async () => {
    await linkSocial(anna.id, "stub-anna");

    const error = await unlinkFromServer(new Headers());

    expect(error).toBeInstanceOf(APIError);
    expect(error).toMatchObject({
      statusCode: 401,
      body: { code: "SESSION_EXPIRED", message: "Session expired" },
    });
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
  });

  it("answers 401 SESSION_EXPIRED when the session cannot be read", async () => {
    await linkSocial(anna.id, "stub-anna");
    await signInAnna();
    const headers = await annaHeaders();
    const { internalAdapter } = await auth.$context;
    vi.spyOn(internalAdapter, "findSession").mockRejectedValue(
      new Error("database down"),
    );

    const error = await unlinkFromServer(headers);

    expect(error).toBeInstanceOf(APIError);
    expect(error).toMatchObject({
      statusCode: 401,
      body: { code: "SESSION_EXPIRED", message: "Session expired" },
    });
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
  });

  it("answers 400 to a request without a body and keeps every row", async () => {
    await linkSocial(anna.id, "stub-anna");
    await signInAnna();
    const headers = await annaHeaders();
    headers.set("origin", "http://localhost:3000");

    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/unlink-account", {
        method: "POST",
        headers,
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
  });

  it("keeps the password when the session cookie is older than the factor", async () => {
    await linkSocial(basia.id, "stub-basia");
    await signInBasia();
    await prisma.user.update({
      where: { id: basia.id },
      data: { twoFactorEnabled: true },
    });

    const response = await browser.post("/unlink-account", {
      accountId: basia.passwordAccountId,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "TWO_FACTOR_NEEDS_PASSWORD",
    });
    expect(await providersOf(basia.id)).toEqual(["credential", "stub"]);
  });

  it("removes the social account", async () => {
    const social = await linkSocial(anna.id, "stub-anna");
    await signInAnna();

    const response = await browser.post("/unlink-account", {
      accountId: social,
    });

    expect(response.status).toBe(200);
    expect(await providersOf(anna.id)).toEqual(["credential"]);
  });

  it("answers 400 for the password account of another user and keeps every row", async () => {
    await linkSocial(anna.id, "stub-anna");
    await linkSocial(basia.id, "stub-basia");
    await signInAnna();

    const response = await browser.post("/unlink-account", {
      accountId: basia.passwordAccountId,
    });

    expect(response.status).toBe(400);
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
    expect(await providersOf(basia.id)).toEqual(["credential", "stub"]);
  });

  it("answers 400 for the password account of another user who has the factor on too", async () => {
    const celina = await createPasswordUser({
      email: "celina@example.com",
      password: PASSWORD,
      factor: "on",
    });
    await linkSocial(anna.id, "stub-anna");
    await signInAnna();

    const response = await browser.post("/unlink-account", {
      accountId: celina.passwordAccountId,
    });

    expect(response.status).toBe(400);
    expect(await providersOf(celina.id)).toEqual(["credential"]);
  });

  it.each([
    ["no account id", {}],
    ["an account id that is not a string", { accountId: 7 }],
    ["an account id that is not an id", { accountId: "credential" }],
  ])("%s answers 400 and keeps every row", async (_case, body) => {
    await linkSocial(anna.id, "stub-anna");
    await signInAnna();

    const response = await browser.post("/unlink-account", body);

    expect(response.status).toBe(400);
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
  });

  it("without a session answers 401 and keeps every row", async () => {
    await linkSocial(anna.id, "stub-anna");

    const response = await browser.post("/unlink-account", {
      accountId: anna.passwordAccountId,
    });

    expect(response.status).toBe(401);
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
  });

  it("between the password and the code answers 401 and keeps every row", async () => {
    await linkSocial(anna.id, "stub-anna");
    await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });

    const response = await browser.post("/unlink-account", {
      accountId: anna.passwordAccountId,
    });

    expect(response.status).toBe(401);
    expect(await providersOf(anna.id)).toEqual(["credential", "stub"]);
  });

  it("lets a user without the factor remove the password", async () => {
    await linkSocial(basia.id, "stub-basia");
    await signInBasia();

    const response = await browser.post("/unlink-account", {
      accountId: basia.passwordAccountId,
    });

    expect(response.status).toBe(200);
    expect(await providersOf(basia.id)).toEqual(["stub"]);
  });
});
