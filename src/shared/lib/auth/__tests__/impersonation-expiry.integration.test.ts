import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, mockRedirect } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
  mockRedirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
}));

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
  cookies: vi.fn(),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));

import { auth } from "@/shared/lib/auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

let world: {
  superadminId: string;
  targetId: string;
  superadminHeaders: Headers;
};

async function signedTokenCookie(token: string): Promise<string> {
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return cookie.split(";")[0] ?? "";
}

async function headersFor(userId: string, organizationId: string) {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  return new Headers({ cookie: await signedTokenCookie(token) });
}

function liveCookieHeader(response: Response): Headers {
  const live = new Map<string, string>();
  for (const setCookie of response.headers.getSetCookie()) {
    const [pair = ""] = setCookie.split(";");
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (value === "") {
      live.delete(name);
    } else {
      live.set(name, value);
    }
  }
  return new Headers({
    cookie: [...live].map(([name, value]) => `${name}=${value}`).join("; "),
  });
}

async function startThroughHandler(): Promise<Headers> {
  const requestHeaders = new Headers(world.superadminHeaders);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", ORIGIN);
  const response = await withImpersonationStart("TICKET-42", () =>
    auth.handler(
      new Request(`${ORIGIN}/api/auth/admin/impersonate-user`, {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify({ userId: world.targetId }),
      }),
    ),
  );
  expect(response.status).toBe(200);
  return liveCookieHeader(response);
}

async function expireImpersonationSession() {
  const updated = await prisma.session.updateMany({
    where: { userId: world.targetId, impersonatedBy: { not: null } },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  expect(updated.count).toBe(1);
}

beforeEach(async () => {
  mockRedirect.mockClear();
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const target = await createUser({ email: "target@a.example" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: target.id, role: "member" }],
  });
  world = {
    superadminId: superadmin.id,
    targetId: target.id,
    superadminHeaders: await headersFor(superadmin.id, org.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an impersonation session past its expiry", () => {
  it("is a live session as the target before it expires", async () => {
    const cookieHeaders = await startThroughHandler();

    const session = await auth.api.getSession({
      headers: cookieHeaders,
      query: { disableCookieCache: true },
    });

    expect(session?.user.id).toBe(world.targetId);
  });

  it("makes getSession return null, and does not fall back to the actor's session", async () => {
    const cookieHeaders = await startThroughHandler();
    expect(cookieHeaders.get("cookie")).toContain("better-auth.admin_session");
    await expireImpersonationSession();

    const session = await auth.api.getSession({
      headers: cookieHeaders,
      query: { disableCookieCache: true },
    });

    expect(session).toBeNull();
  });

  it("makes getOrgContext redirect to /sign-in instead of restoring the actor", async () => {
    headerStore.current = await startThroughHandler();
    await expireImpersonationSession();

    await expect(getOrgContext()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "pl",
    });
  });
});
