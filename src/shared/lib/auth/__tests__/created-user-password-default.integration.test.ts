import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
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
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  adminCookie = await cookieFor(admin.id, org.id);
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("POST /api/auth/admin/create-user without an auth.password setting", () => {
  it("refuses 7 characters with 400 PASSWORD_TOO_SHORT and creates nobody", async () => {
    const response = await createAccount({ password: "seven77" }, adminCookie);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "PASSWORD_TOO_SHORT",
      message: "The password must have at least 8 characters",
    });
    expect(await newAccounts()).toBe(0);
  });

  it("accepts 8 characters with 200", async () => {
    const response = await createAccount({ password: "eight888" }, adminCookie);

    expect(response.status).toBe(200);
    expect(await newAccounts()).toBe(1);
  });
});
