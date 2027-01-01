import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { password: { minLength: 14 } } },
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: settings,
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleSetups: [],
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const NEW_EMAIL = "ann@example.com";

let adminCookie = "";
let personCookie = "";

async function cookieFor(userId: string, organizationId: string) {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return cookie.split(";")[0] ?? "";
}

function post(path: string, body: unknown, cookie?: string) {
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        ...(cookie === undefined ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
  );
}

function createAccount(fields: { password?: unknown }, cookie?: string) {
  return post(
    "/admin/create-user",
    { email: NEW_EMAIL, name: "Ann", ...fields },
    cookie,
  );
}

function newAccounts() {
  return prisma.user.count({ where: { email: NEW_EMAIL } });
}

beforeEach(async () => {
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const person = await createUser({ email: "person@a.example" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: person.id, role: "admin" },
    ],
  });
  adminCookie = await cookieFor(admin.id, org.id);
  personCookie = await cookieFor(person.id, org.id);
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("POST /api/auth/admin/create-user with auth.password.minLength 14", () => {
  it.each([
    ["13 characters", "thirteen-char"],
    ["an empty string", ""],
  ])(
    "refuses %s with 400 PASSWORD_TOO_SHORT and creates nobody",
    async (_case, password) => {
      const response = await createAccount({ password }, adminCookie);

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "PASSWORD_TOO_SHORT",
        message: "The password must have at least 14 characters",
      });
      expect(await newAccounts()).toBe(0);
    },
  );

  it("accepts 14 characters and the new person signs in with them", async () => {
    const response = await createAccount(
      { password: "fourteen-chars" },
      adminCookie,
    );

    expect(response.status).toBe(200);
    const signedIn = await post("/sign-in/email", {
      email: NEW_EMAIL,
      password: "fourteen-chars",
    });
    expect(signedIn.status).toBe(200);
  });

  it("creates an account without a password", async () => {
    const response = await createAccount({}, adminCookie);

    expect(response.status).toBe(200);
    expect(await newAccounts()).toBe(1);
  });

  it("refuses a password that is not a string with 400 and creates nobody", async () => {
    const response = await createAccount({ password: 123 }, adminCookie);

    expect(response.status).toBe(400);
    expect(await newAccounts()).toBe(0);
  });

  it("refuses a caller without a session with 401 and creates nobody", async () => {
    const response = await createAccount({ password: "fourteen-chars" });

    expect(response.status).toBe(401);
    expect(await newAccounts()).toBe(0);
  });

  it("refuses an organization admin without a global role with 403 and creates nobody", async () => {
    const response = await createAccount(
      { password: "fourteen-chars" },
      personCookie,
    );

    expect(response.status).toBe(403);
    expect(await newAccounts()).toBe(0);
  });
});
