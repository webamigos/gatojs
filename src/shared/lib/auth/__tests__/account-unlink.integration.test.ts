import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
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
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

let world: {
  ada: { id: string };
  bob: { id: string };
  orgA: string;
};

async function sessionCookie(userId: string): Promise<string> {
  const session = await createSession({
    userId,
    activeOrganizationId: world.orgA,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

async function unlink(
  body: Record<string, unknown>,
  cookie: string | null,
): Promise<Response> {
  const headers = new Headers({
    origin: ORIGIN,
    "content-type": "application/json",
  });
  if (cookie !== null) {
    headers.set("cookie", cookie);
  }
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/unlink-account`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

async function providersOf(userId: string): Promise<string[]> {
  const accounts = await prisma.account.findMany({
    where: { userId },
    select: { providerId: true },
    orderBy: { providerId: "asc" },
  });
  return accounts.map((account) => account.providerId);
}

async function addAccount(
  userId: string,
  providerId: string,
  accountId: string,
): Promise<string> {
  const row = await prisma.account.create({
    data: {
      userId,
      providerId,
      accountId,
      password: providerId === "credential" ? "hash" : null,
    },
    select: { id: true },
  });
  return row.id;
}

beforeEach(async () => {
  await resetDatabase();
  const ada = await createUser({ email: "ada@example.com" });
  const bob = await createUser({ email: "bob@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: ada.id, role: "owner" },
      { userId: bob.id, role: "member" },
    ],
  });
  world = { ada, bob, orgA: orgA.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/auth/unlink-account", () => {
  it("removes a linked provider when the user keeps a password", async () => {
    await addAccount(world.ada.id, "credential", world.ada.id);
    const github = await addAccount(world.ada.id, "github", "gh-ada");

    const response = await unlink(
      { accountId: github },
      await sessionCookie(world.ada.id),
    );

    expect(response.status).toBe(200);
    expect(await providersOf(world.ada.id)).toEqual(["credential"]);
  });

  it("removes one of two linked providers when no password is set", async () => {
    const github = await addAccount(world.ada.id, "github", "gh-ada");
    await addAccount(world.ada.id, "google", "g-ada");

    const response = await unlink(
      { accountId: github },
      await sessionCookie(world.ada.id),
    );

    expect(response.status).toBe(200);
    expect(await providersOf(world.ada.id)).toEqual(["google"]);
  });

  it("refuses to remove the only sign-in method and keeps the row", async () => {
    const google = await addAccount(world.ada.id, "google", "g-ada");

    const response = await unlink(
      { accountId: google },
      await sessionCookie(world.ada.id),
    );

    expect(response.status).toBe(400);
    expect(await providersOf(world.ada.id)).toEqual(["google"]);
  });

  it("refuses to remove the password when it is the only sign-in method", async () => {
    const password = await addAccount(world.ada.id, "credential", world.ada.id);

    const response = await unlink(
      { accountId: password },
      await sessionCookie(world.ada.id),
    );

    expect(response.status).toBe(400);
    expect(await providersOf(world.ada.id)).toEqual(["credential"]);
  });

  it("refuses a request without a session and keeps every row", async () => {
    await addAccount(world.ada.id, "credential", world.ada.id);
    const github = await addAccount(world.ada.id, "github", "gh-ada");

    const response = await unlink({ accountId: github }, null);

    expect(response.status).toBe(401);
    expect(await providersOf(world.ada.id)).toEqual(["credential", "github"]);
  });

  it("refuses another user's account id and keeps both users' rows", async () => {
    await addAccount(world.ada.id, "credential", world.ada.id);
    const adaGithub = await addAccount(world.ada.id, "github", "gh-ada");
    await addAccount(world.bob.id, "credential", world.bob.id);
    await addAccount(world.bob.id, "github", "gh-bob");

    const response = await unlink(
      { accountId: adaGithub },
      await sessionCookie(world.bob.id),
    );

    expect(response.status).toBe(400);
    expect(await providersOf(world.ada.id)).toEqual(["credential", "github"]);
    expect(await providersOf(world.bob.id)).toEqual(["credential", "github"]);
  });

  it("refuses the provider's own account id of another user", async () => {
    await addAccount(world.ada.id, "credential", world.ada.id);
    await addAccount(world.ada.id, "github", "gh-ada");
    await addAccount(world.bob.id, "credential", world.bob.id);
    await addAccount(world.bob.id, "github", "gh-bob");

    const response = await unlink(
      { accountId: "gh-ada" },
      await sessionCookie(world.bob.id),
    );

    expect(response.status).toBe(400);
    expect(await providersOf(world.ada.id)).toEqual(["credential", "github"]);
    expect(await providersOf(world.bob.id)).toEqual(["credential", "github"]);
  });
});
