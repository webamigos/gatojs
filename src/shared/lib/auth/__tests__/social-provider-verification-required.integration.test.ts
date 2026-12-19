import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { envOverrides, githubProfile } = vi.hoisted(() => {
  const credentials = {
    AUTH_GITHUB_CLIENT_ID: "gh-client-id",
    AUTH_GITHUB_CLIENT_SECRET: "gh-client-secret",
  };
  Object.assign(process.env, credentials);
  return {
    envOverrides: { ...credentials } as Record<string, unknown>,
    githubProfile: {
      name: "Ada" as string | null,
      avatar: "https://avatars.example.com/a.png",
      verified: true,
    },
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
      auth: {
        emailVerification: "required",
        socialProviders: [{ id: "github", scopes: ["read:org"] }],
      },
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

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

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
      json({
        access_token: "gh-access-token",
        token_type: "bearer",
        scope: "read:user,user:email,read:org",
      }),
    );
  }
  if (url === "https://api.github.com/user") {
    return Promise.resolve(
      json({
        id: 4242,
        login: "ada-gh",
        name: githubProfile.name,
        email: "ada@example.com",
        avatar_url: githubProfile.avatar,
        location: "London",
        company: "Analytical Engines",
      }),
    );
  }
  if (url === "https://api.github.com/user/emails") {
    return Promise.resolve(
      json([
        {
          email: "ada@example.com",
          primary: true,
          verified: githubProfile.verified,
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

async function startGitHub(): Promise<{ start: Response; url: URL }> {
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
  const body = (await start.clone().json()) as { url?: string };
  return { start, url: new URL(body.url ?? "http://missing.invalid") };
}

async function signInWithGitHub(): Promise<Response> {
  const { start, url } = await startGitHub();
  const state = url.searchParams.get("state") ?? "";
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/callback/github?code=gh-code&state=${encodeURIComponent(state)}`,
      { method: "GET", headers: { cookie: cookiesOf(start).join("; ") } },
    ),
  );
}

async function storedUser() {
  return prisma.user.findUnique({
    where: { email: "ada@example.com" },
    select: { id: true, name: true, image: true, emailVerified: true },
  });
}

beforeEach(async () => {
  envOverrides.AUTH_PUBLIC_SIGNUP = true;
  envOverrides.MULTI_ORG = false;
  Object.assign(githubProfile, {
    name: "Ada",
    avatar: "https://avatars.example.com/a.png",
    verified: true,
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(fakeGitHub);
  mailCapture.clear();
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
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("GitHub configured through auth.socialProviders", () => {
  it("starts on GitHub with the env client id, the app callback and the default scopes plus read:org", async () => {
    const { start, url } = await startGitHub();

    expect(start.status).toBe(200);
    expect(`${url.origin}${url.pathname}`).toBe(
      "https://github.com/login/oauth/authorize",
    );
    expect(url.searchParams.get("client_id")).toBe("gh-client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/auth/callback/github",
    );
    const scopes = (url.searchParams.get("scope") ?? "").split(" ");
    expect(scopes).toContain("read:user");
    expect(scopes).toContain("user:email");
    expect(scopes).toContain("read:org");
  });
});

describe("email verification required on providers", () => {
  it("an unverified GitHub email creates no user and no session and lands on email_not_verified", async () => {
    githubProfile.verified = false;
    const sessionsBefore = await prisma.session.count();

    const callback = await signInWithGitHub();

    expect(callback.status).toBe(302);
    const location = new URL(callback.headers.get("location") ?? "", ORIGIN);
    expect(`${location.origin}${location.pathname}`).toBe(
      "http://localhost:3000/sign-in",
    );
    expect(location.searchParams.get("error")).toBe("email_not_verified");
    expect(await storedUser()).toBeNull();
    expect(
      await prisma.account.count({ where: { providerId: "github" } }),
    ).toBe(0);
    expect(await prisma.session.count()).toBe(sessionsBefore);
  });

  it("a verified GitHub email signs the new user in", async () => {
    const callback = await signInWithGitHub();

    expect(callback.headers.get("location")).toBe("/dashboard");
    const user = await storedUser();
    expect(user?.emailVerified).toBe(true);
    expect(await prisma.session.count({ where: { userId: user?.id } })).toBe(1);
  });
});

describe("the provider profile reaching the user row", () => {
  it("trims the name and strips control characters", async () => {
    githubProfile.name = "  Ada\u0007 Lovelace ";

    await signInWithGitHub();

    expect((await storedUser())?.name).toBe("Ada Lovelace");
  });

  it("cuts a 300-character name to 100 characters instead of failing the sign-up", async () => {
    githubProfile.name = `${"q".repeat(100)}${"z".repeat(200)}`;

    const callback = await signInWithGitHub();

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect((await storedUser())?.name).toBe(
      "qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
    );
  });

  it("falls back to the email local part for an empty name", async () => {
    githubProfile.name = "";

    await signInWithGitHub();

    expect((await storedUser())?.name).toBe("ada");
  });

  it("stores no image for an http avatar instead of failing the sign-up", async () => {
    githubProfile.avatar = "http://avatars.example.com/a.png";

    const callback = await signInWithGitHub();

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect((await storedUser())?.image).toBeNull();
  });
});
