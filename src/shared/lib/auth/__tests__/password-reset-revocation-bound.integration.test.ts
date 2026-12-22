import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { headerStore, mockRedirect } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
  mockRedirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
}));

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
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
  cookies: vi.fn(),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const OLD_PASSWORD = "old-password-123";
const NEW_PASSWORD = "brand-new-password-1";

let userId: string;
let organizationId: string;
let cookieA: string;

function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .join("; ");
}

async function post(path: string, body: unknown, cookie = "") {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        ...(cookie === "" ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
  );
}

async function resetPasswordThroughMailedFlow(): Promise<void> {
  const requested = await post("/request-password-reset", {
    email: "owner@a.example",
    redirectTo: `${ORIGIN}/reset-password`,
  });
  expect(requested.status).toBe(200);
  const row = await prisma.verification.findFirstOrThrow({
    where: { identifier: { startsWith: "reset-password:" } },
    select: { identifier: true },
  });
  const reset = await post("/reset-password", {
    newPassword: NEW_PASSWORD,
    token: row.identifier.slice("reset-password:".length),
  });
  expect(reset.status).toBe(200);
}

beforeEach(async () => {
  await resetDatabase();
  mailCapture.clear();
  mockRedirect.mockClear();
  const owner = await createUser({ email: "owner@a.example", role: "admin" });
  userId = owner.id;
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  organizationId = org.id;
  const context = await auth.$context;
  await prisma.account.create({
    data: {
      userId: owner.id,
      accountId: owner.id,
      providerId: "credential",
      password: await context.password.hash(OLD_PASSWORD),
    },
  });
  const signedIn = await post("/sign-in/email", {
    email: "owner@a.example",
    password: OLD_PASSWORD,
  });
  expect(signedIn.status).toBe(200);
  const tokenCookie = cookiesFrom(signedIn);
  const warmed = await auth.handler(
    new Request(`${ORIGIN}/api/auth/get-session`, {
      headers: { cookie: tokenCookie },
    }),
  );
  expect(warmed.status).toBe(200);
  cookieA = [tokenCookie, cookiesFrom(warmed)].join("; ");
  headerStore.current = new Headers({ cookie: cookieA });
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a session cookie with a warm cookie cache before a password reset", () => {
  it("is a working session before the reset", async () => {
    const context = await getOrgContext();

    expect(context.userId).toBe(userId);
    expect(context.organizationId).toBe(organizationId);
  });
});

describe("the same cookie after the password was reset through the reset flow", () => {
  beforeEach(async () => {
    await resetPasswordThroughMailedFlow();
  });

  it("has no session row left", async () => {
    expect(await prisma.session.count({ where: { userId } })).toBe(0);
  });

  it("makes getOrgContext redirect to /sign-in", async () => {
    await expect(getOrgContext()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "pl",
    });
  });

  it("is refused by POST /organization/invite-member with 401 SESSION_EXPIRED and creates no invitation", async () => {
    const response = await post(
      "/organization/invite-member",
      { email: "new@a.example", role: "member", organizationId },
      cookieA,
    );

    expect(response.status).toBe(401);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "SESSION_EXPIRED",
    );
    expect(await prisma.invitation.count()).toBe(0);
  });

  it("is refused by POST /unlink-account with 401 SESSION_EXPIRED and keeps the account", async () => {
    const response = await post(
      "/unlink-account",
      { providerId: "credential" },
      cookieA,
    );

    expect(response.status).toBe(401);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "SESSION_EXPIRED",
    );
    expect(
      await prisma.account.count({
        where: { userId, providerId: "credential" },
      }),
    ).toBe(1);
  });

  it("is refused by POST /update-user with 403 ACCOUNT_PAGE_ONLY and leaves the name unchanged", async () => {
    const response = await post("/update-user", { name: "Renamed" }, cookieA);

    expect(response.status).toBe(403);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "ACCOUNT_PAGE_ONLY",
    );
    const row = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { name: true },
    });
    expect(row.name).toBe("owner");
  });
});
