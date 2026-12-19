import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { envOverrides, githubEmail } = vi.hoisted(() => {
  const credentials = {
    AUTH_GITHUB_CLIENT_ID: "gh-client-id",
    AUTH_GITHUB_CLIENT_SECRET: "gh-client-secret",
  };
  Object.assign(process.env, credentials);
  return {
    envOverrides: { ...credentials } as Record<string, unknown>,
    githubEmail: { verified: false },
  };
});

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {
      auth: { emailVerification: "off", socialProviders: [{ id: "github" }] },
    },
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
    authPlugins: [],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

function fakeGitHub(input: RequestInfo | URL): Promise<Response> {
  const url = requestUrl(input);
  if (url.startsWith("https://github.com/login/oauth/access_token")) {
    return Promise.resolve(
      json({ access_token: "gh-access-token", token_type: "bearer" }),
    );
  }
  if (url === "https://api.github.com/user") {
    return Promise.resolve(
      json({
        id: 4242,
        login: "ada-gh",
        name: "Ada",
        email: "ada@example.com",
        avatar_url: "https://avatars.example.com/a.png",
      }),
    );
  }
  if (url === "https://api.github.com/user/emails") {
    return Promise.resolve(
      json([
        {
          email: "ada@example.com",
          primary: true,
          verified: githubEmail.verified,
        },
      ]),
    );
  }
  return Promise.reject(new Error(`unexpected network call to ${url}`));
}

function cookiesOf(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "");
}

async function signInWithGitHub(): Promise<Response> {
  const start = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "github",
        callbackURL: "/dashboard",
        disableRedirect: true,
      }),
    }),
  );
  const { url } = (await start.clone().json()) as { url?: string };
  const state = new URL(url ?? "http://missing.invalid").searchParams.get(
    "state",
  );
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/callback/github?code=gh-code&state=${encodeURIComponent(state ?? "")}`,
      { method: "GET", headers: { cookie: cookiesOf(start).join("; ") } },
    ),
  );
}

beforeEach(async () => {
  githubEmail.verified = false;
  envOverrides.AUTH_PUBLIC_SIGNUP = true;
  envOverrides.MULTI_ORG = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(fakeGitHub);
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await prisma.$disconnect();
});

describe("email verification off on providers", () => {
  it("an unverified GitHub email creates no user and lands on email_not_verified", async () => {
    const callback = await signInWithGitHub();

    expect(callback.status).toBe(302);
    const location = new URL(callback.headers.get("location") ?? "", ORIGIN);
    expect(`${location.origin}${location.pathname}`).toBe(
      "http://localhost:3000/sign-in",
    );
    expect(location.searchParams.get("error")).toBe("email_not_verified");
    expect(
      await prisma.user.count({ where: { email: "ada@example.com" } }),
    ).toBe(0);
    expect(
      await prisma.account.count({ where: { providerId: "github" } }),
    ).toBe(0);
  });

  it("a verified GitHub email gets a session and the user row has emailVerified true", async () => {
    githubEmail.verified = true;

    const callback = await signInWithGitHub();

    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe("/dashboard");
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "ada@example.com" },
      select: { id: true, emailVerified: true },
    });
    expect(user.emailVerified).toBe(true);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);
  });
});
