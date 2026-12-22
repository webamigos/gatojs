import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { requestState } = vi.hoisted(() => ({
  requestState: { headers: new Headers() },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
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

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { getSelfContext } from "../self-context";

const ORIGIN = "http://localhost:3000";

async function signIn(
  userId: string,
  activeOrganizationId: string | null = null,
): Promise<string> {
  const session = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  const tokenCookie = signed.split(";")[0] ?? "";
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/get-session`, {
      headers: { cookie: tokenCookie },
    }),
  );
  const dataCookie = response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .find((entry) => entry.startsWith("better-auth.session_data="));
  expect(dataCookie).toBeDefined();
  return `${tokenCookie}; ${dataCookie}`;
}

function requestWith(cookie: string): void {
  requestState.headers = new Headers({ cookie });
}

function cachedSession() {
  return auth.api.getSession({ headers: requestState.headers });
}

let userId: string;

beforeEach(async () => {
  await resetDatabase();
  userId = (await createUser({ email: "ann@a.example", role: "admin" })).id;
  requestWith(await signIn(userId));
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("getSelfContext with a warm cookie cache", () => {
  it("returns the signed-in user without an active organization", async () => {
    await expect(getSelfContext()).resolves.toStrictEqual({
      scope: "self",
      userId,
      userRole: "admin",
      impersonatedBy: null,
    });
  });

  it("refuses a revoked session the cookie cache still serves", async () => {
    await prisma.session.deleteMany({ where: { userId } });

    expect((await cachedSession())?.user.id).toBe(userId);
    await expect(getSelfContext()).rejects.toMatchObject({
      name: "DomainError",
      code: "core.session-expired",
    });
  });

  it("returns the stored global role after a demotion the cookie cache has not seen", async () => {
    await prisma.user.update({ where: { id: userId }, data: { role: "user" } });

    expect((await cachedSession())?.user.role).toBe("admin");
    await expect(getSelfContext()).resolves.toHaveProperty("userRole", "user");
  });

  it("refuses a request without a session cookie", async () => {
    requestState.headers = new Headers();

    await expect(getSelfContext()).rejects.toMatchObject({
      code: "core.session-expired",
    });
  });

  it("two users with different active organizations each get only their own identity", async () => {
    const other = await createUser({ email: "bob@b.example" });
    const otherOrganization = await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: other.id, role: "owner" }],
    });
    const ownCookie = requestState.headers.get("cookie") ?? "";

    requestWith(await signIn(other.id, otherOrganization.id));
    await expect(getSelfContext()).resolves.toStrictEqual({
      scope: "self",
      userId: other.id,
      userRole: "user",
      impersonatedBy: null,
    });
    requestWith(ownCookie);
    await expect(getSelfContext()).resolves.toHaveProperty("userId", userId);
  });
});
