import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { envOverrides, stubProfile, legalState } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  stubProfile: {
    id: "stub-account-1",
    email: "social@example.com",
    name: "Social",
    emailVerified: true,
  },
  legalState: {
    cookieCategories: [] as string[],
    consentVersion: 1,
    termsVersion: 3,
    consentCookieName: "cookie_consent",
    consentMaxAgeDays: 180,
    signupTermsAcceptance: true,
  },
}));

vi.mock("@/features/legal/legal.config", () => ({ legalConfig: legalState }));
vi.mock("@/features/legal/legal-settings", () => ({
  legalSettings: { config: legalState, error: null },
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  const { signupFields } = await import("@/features/legal/signup");
  const { signupHandler } = await import("@/features/legal/signup.server");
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
          typeof key === "string" && key in envOverrides
            ? envOverrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
    authPlugins: [stubSocialProvider({ id: "stub", profile: stubProfile })],
    auditSinks: [],
    moduleSubscribers: [],
    signupFieldDefinitions: [{ module: "legal", value: signupFields }],
    signupHandlers: [{ module: "legal", value: signupHandler }],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { signupFields } from "@/features/legal/signup";
import { signupHandler } from "@/features/legal/signup.server";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "Haslo-testowe-123!";

interface AcceptanceRow {
  userId: string;
  version: number;
  method: string;
}

function cookiesOf(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "");
}

function post(path: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function signUp(signupFieldValues?: unknown): Promise<Response> {
  return post("/sign-up/email", {
    name: "Ada",
    email: "ada@example.com",
    password: PASSWORD,
    ...(signupFieldValues === undefined
      ? {}
      : { signupFields: signupFieldValues }),
  });
}

async function startSocial(signupFieldValues: unknown): Promise<{
  start: Response;
  url: string | undefined;
}> {
  const start = await post("/sign-in/social", {
    provider: "stub",
    callbackURL: "/dashboard",
    disableRedirect: true,
    requestSignUp: true,
    additionalData: { signupFields: signupFieldValues },
  });
  const parsed = (await start.clone().json()) as { url?: string };
  return { start, url: parsed.url };
}

function finishSocial(started: {
  start: Response;
  url: string | undefined;
}): Promise<Response> {
  const state = new URL(started.url ?? "").searchParams.get("state") ?? "";
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/callback/stub?code=stub-code&state=${encodeURIComponent(state)}`,
      {
        method: "GET",
        headers: { cookie: cookiesOf(started.start).join("; ") },
      },
    ),
  );
}

async function acceptances(): Promise<AcceptanceRow[]> {
  return prisma.$queryRaw<AcceptanceRow[]>`
    SELECT "userId"::text AS "userId", version, method
    FROM legal_terms_acceptances
    ORDER BY version, method
  `;
}

async function userIdOf(email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { email },
    select: { id: true },
  });
  return user.id;
}

async function userCount(email: string): Promise<number> {
  return prisma.user.count({ where: { email } });
}

function termsConsent(): { href: string; version: number } {
  const consent = signupFields[0]?.consent;
  if (!consent) {
    throw new Error("legal.terms is missing from the legal sign-up fields");
  }
  return consent as { href: string; version: number };
}

function setTermsVersion(version: number): void {
  legalState.termsVersion = version;
  termsConsent().version = version;
}

let world: { organizationId: string };

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = true;
  envOverrides.MULTI_ORG = true;
  Object.assign(stubProfile, {
    id: "stub-account-1",
    email: "social@example.com",
    name: "Social",
    emailVerified: true,
  });
  setTermsVersion(3);
  mailCapture.clear();
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  const organization = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  world = { organizationId: organization.id };
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("terms acceptance through password sign-up", () => {
  it("a ticked box stores one row with the accepted version and the password method", async () => {
    const response = await signUp({ "legal.terms": 3 });

    expect(response.status).toBe(200);
    const userId = await userIdOf("ada@example.com");
    expect(await acceptances()).toEqual([
      { userId, version: 3, method: "password" },
    ]);
  });

  it("an older version while the current one is 3 → 400 SIGNUP_CONSENT_OUTDATED, no user and no row", async () => {
    const response = await signUp({ "legal.terms": 2 });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_CONSENT_OUTDATED",
      fieldId: "legal.terms",
    });
    expect(await userCount("ada@example.com")).toBe(0);
    expect(await acceptances()).toEqual([]);
  });

  it("a newer version than the current one → 400 SIGNUP_CONSENT_OUTDATED and no row", async () => {
    const response = await signUp({ "legal.terms": 4 });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_CONSENT_OUTDATED",
      fieldId: "legal.terms",
    });
    expect(await acceptances()).toEqual([]);
  });

  it("a missing box → 400 SIGNUP_FIELD_INVALID for legal.terms, no user and no row", async () => {
    const response = await signUp({});

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "legal.terms",
    });
    expect(await userCount("ada@example.com")).toBe(0);
    expect(await acceptances()).toEqual([]);
  });

  it("a boolean true instead of the version → 400 SIGNUP_FIELD_INVALID and no row", async () => {
    const response = await signUp({ "legal.terms": true });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "legal.terms",
    });
    expect(await acceptances()).toEqual([]);
  });

  it("a request with no signupFields at all → 400 and no row", async () => {
    const response = await signUp();

    expect(response.status).toBe(400);
    expect(await acceptances()).toEqual([]);
  });

  it("terms version 1 submitted while termsVersion is 2 → 400 SIGNUP_CONSENT_OUTDATED and no row", async () => {
    setTermsVersion(2);

    const response = await signUp({ "legal.terms": 1 });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_CONSENT_OUTDATED",
      fieldId: "legal.terms",
    });
    expect(await acceptances()).toEqual([]);
  });

  it("the version follows a raised termsVersion", async () => {
    setTermsVersion(7);

    const response = await signUp({ "legal.terms": 7 });

    expect(response.status).toBe(200);
    expect((await acceptances()).map((row) => row.version)).toEqual([7]);
  });
});

describe("terms acceptance through social sign-up", () => {
  it("a social sign-up from the sign-up page stores version 3 with the method social:stub", async () => {
    const started = await startSocial({ "legal.terms": 3 });
    const callback = await finishSocial(started);

    expect(callback.headers.get("location")).toBe("/dashboard");
    const userId = await userIdOf("social@example.com");
    expect(await acceptances()).toEqual([
      { userId, version: 3, method: "social:stub" },
    ]);
  });

  it("an outdated version at /sign-in/social → 400 SIGNUP_CONSENT_OUTDATED and no provider URL", async () => {
    const started = await startSocial({ "legal.terms": 2 });

    expect(started.start.status).toBe(400);
    expect(await started.start.json()).toMatchObject({
      code: "SIGNUP_CONSENT_OUTDATED",
      fieldId: "legal.terms",
    });
    expect(started.url).toBeUndefined();
    expect(await acceptances()).toEqual([]);
  });

  it("termsVersion raised to 4 during the provider round trip still records the accepted version 3", async () => {
    const started = await startSocial({ "legal.terms": 3 });
    setTermsVersion(4);

    const callback = await finishSocial(started);

    expect(callback.headers.get("location")).toBe("/dashboard");
    const userId = await userIdOf("social@example.com");
    expect(await acceptances()).toEqual([
      { userId, version: 3, method: "social:stub" },
    ]);
  });
});

describe("the legal sign-up handler", () => {
  async function seededUser(email: string): Promise<{ id: string }> {
    return createUser({ email });
  }

  it("records the version from the submitted value, not from the config", async () => {
    const user = await seededUser("direct@example.com");
    setTermsVersion(9);

    await signupHandler({
      userId: user.id,
      organizationId: world.organizationId,
      values: { "legal.terms": 5 },
      method: { kind: "password" },
      invitationId: null,
    });

    expect(await acceptances()).toEqual([
      { userId: user.id, version: 5, method: "password" },
    ]);
  });

  it("resolves undefined and stores no row when values is empty", async () => {
    const user = await seededUser("direct@example.com");

    await expect(
      signupHandler({
        userId: user.id,
        organizationId: world.organizationId,
        values: {},
        method: { kind: "password" },
        invitationId: null,
      }),
    ).resolves.toBeUndefined();

    expect(await acceptances()).toEqual([]);
  });

  it("resolves undefined and stores no row when the value is a string", async () => {
    const user = await seededUser("direct@example.com");

    await expect(
      signupHandler({
        userId: user.id,
        organizationId: world.organizationId,
        values: { "legal.terms": "3" },
        method: { kind: "password" },
        invitationId: null,
      }),
    ).resolves.toBeUndefined();

    expect(await acceptances()).toEqual([]);
  });

  it("names the method after the provider for a social sign-up", async () => {
    const user = await seededUser("direct@example.com");

    await signupHandler({
      userId: user.id,
      organizationId: world.organizationId,
      values: { "legal.terms": 3 },
      method: { kind: "social", providerId: "google" },
      invitationId: null,
    });

    expect(await acceptances()).toEqual([
      { userId: user.id, version: 3, method: "social:google" },
    ]);
  });

  it("running twice for the same user and version leaves one row and does not throw", async () => {
    const user = await seededUser("direct@example.com");
    const input = {
      userId: user.id,
      organizationId: world.organizationId,
      values: { "legal.terms": 3 },
      method: { kind: "password" } as const,
      invitationId: null,
    };

    await signupHandler(input);
    await expect(signupHandler(input)).resolves.toBeUndefined();

    expect(await acceptances()).toEqual([
      { userId: user.id, version: 3, method: "password" },
    ]);
  });

  it("keeps a separate row for each version a user accepted", async () => {
    const user = await seededUser("direct@example.com");
    const base = {
      userId: user.id,
      organizationId: world.organizationId,
      method: { kind: "password" } as const,
      invitationId: null,
    };

    await signupHandler({ ...base, values: { "legal.terms": 3 } });
    await signupHandler({ ...base, values: { "legal.terms": 4 } });

    expect((await acceptances()).map((row) => row.version)).toEqual([3, 4]);
  });

  it("keeps rows of different users apart", async () => {
    const first = await seededUser("first@example.com");
    const second = await seededUser("second@example.com");
    const base = {
      organizationId: world.organizationId,
      values: { "legal.terms": 3 },
      method: { kind: "password" } as const,
      invitationId: null,
    };

    await signupHandler({ ...base, userId: first.id });
    await signupHandler({ ...base, userId: second.id });

    expect((await acceptances()).map((row) => row.userId).sort()).toEqual(
      [first.id, second.id].sort(),
    );
  });

  it("does not change the user row", async () => {
    const user = await seededUser("direct@example.com");
    const before = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });

    await signupHandler({
      userId: user.id,
      organizationId: world.organizationId,
      values: { "legal.terms": 3 },
      method: { kind: "password" },
      invitationId: null,
    });

    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
    ).toEqual(before);
  });

  it("deleting the user deletes the acceptance rows", async () => {
    const user = await seededUser("direct@example.com");
    const other = await seededUser("other@example.com");
    const base = {
      organizationId: world.organizationId,
      values: { "legal.terms": 3 },
      method: { kind: "password" } as const,
      invitationId: null,
    };
    await signupHandler({ ...base, userId: user.id });
    await signupHandler({ ...base, userId: other.id });

    await prisma.user.delete({ where: { id: user.id } });

    expect(await acceptances()).toEqual([
      { userId: other.id, version: 3, method: "password" },
    ]);
  });
});
