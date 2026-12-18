import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { envOverrides, stubProfile } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  stubProfile: {
    id: "stub-account-1",
    email: "ada@example.com",
    name: "Ada",
    emailVerified: true,
  },
}));

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server-registry.generated")>();
  const realEnv = actual.env;
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  return {
    ...actual,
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
    moduleSubscribers: [],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import {
  STUB_AUTHORIZATION_HOST,
  signInThroughStub,
} from "@/test/integration/stub-social-provider";

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  await resetDatabase();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("stubSocialProvider on better-auth 1.7.30", () => {
  it("signInSocial returns an authorization URL on the stub host without touching the network", async () => {
    const { start, startBody } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(start.status).toBe(200);
    expect(new URL(startBody.url ?? "").host).toBe(STUB_AUTHORIZATION_HOST);
  });

  it("the callback signs a public user up with the stub profile and redirects to the callback URL", async () => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [],
    });

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(callback?.status).toBe(302);
    expect(callback?.headers.get("location")).toBe("/dashboard");
    const users = await prisma.user.findMany({
      select: { email: true, name: true, emailVerified: true },
    });
    expect(users).toEqual([
      { email: "ada@example.com", name: "Ada", emailVerified: true },
    ]);
    const accounts = await prisma.account.findMany({
      select: { providerId: true, accountId: true },
    });
    expect(accounts).toEqual([
      { providerId: "stub", accountId: "stub-account-1" },
    ]);
  });
});
