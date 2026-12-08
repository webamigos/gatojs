import { Redis } from "ioredis";
import type { BetterAuthOptions } from "better-auth";
import { serializeSignedCookie } from "better-call";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { headerStore } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
}));

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/server-registry.generated", async () => ({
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
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "pl"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(async () => ({ data: null })),
  sendPasswordResetEmail: vi.fn(async () => undefined),
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
}));

const REDIS_URL = process.env.INTEGRATION_REDIS_URL ?? "redis://localhost:6390";
const DEAD_REDIS_URL = "redis://127.0.0.1:6399";
const PREFIX_PATTERN = "gato:rate-limit:*198.51.100.*";

async function loadAuth(redisUrl: string) {
  vi.stubEnv("REDIS_URL", redisUrl);
  vi.resetModules();
  const { logger } = await import("@/shared/lib/logger");
  const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
  const { auth } = await import("@/shared/lib/auth");
  (await auth.$context).rateLimit.enabled = true;
  return { auth, warn };
}

function signIn(
  auth: Awaited<ReturnType<typeof loadAuth>>["auth"],
  ip: string,
) {
  return auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": ip,
      },
      body: JSON.stringify({
        email: "nobody@example.com",
        password: "wrong-password-1",
      }),
    }),
  );
}

describe("sign-in rate limit shared through Redis", () => {
  let redis: Redis | undefined;

  async function clean() {
    const keys = (await redis?.keys(PREFIX_PATTERN)) ?? [];
    if (keys.length > 0) {
      await redis?.del(...keys);
    }
  }

  beforeAll(async () => {
    redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
    await redis.ping();
  });

  beforeEach(clean);

  afterEach(async () => {
    await clean();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await redis?.quit();
  });

  it("without REDIS_URL the 4th sign-in from one IP is 429 with a retry header, and Redis stays untouched", async () => {
    const { auth, warn } = await loadAuth("");

    const responses = [
      await signIn(auth, "198.51.100.1"),
      await signIn(auth, "198.51.100.1"),
      await signIn(auth, "198.51.100.1"),
      await signIn(auth, "198.51.100.1"),
    ];

    expect(responses.map((response) => response.status)).toEqual([
      401, 401, 401, 429,
    ]);
    expect(responses[3]?.headers.get("x-retry-after")).toMatch(/^([1-9]|10)$/);
    expect(await redis?.keys(PREFIX_PATTERN)).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("two replicas on one Redis share the limit: 2 requests to each, the 4th is 429", async () => {
    const first = await loadAuth(REDIS_URL);
    const second = await loadAuth(REDIS_URL);

    const responses = [
      await signIn(first.auth, "198.51.100.2"),
      await signIn(first.auth, "198.51.100.2"),
      await signIn(second.auth, "198.51.100.2"),
      await signIn(second.auth, "198.51.100.2"),
    ];

    expect(responses.map((response) => response.status)).toEqual([
      401, 401, 401, 429,
    ]);
    expect(responses[3]?.headers.get("x-retry-after")).toMatch(/^([1-9]|10)$/);
    const key = "gato:rate-limit:acme:198.51.100.2|/sign-in/email";
    expect(await redis?.keys("gato:rate-limit:*198.51.100.2*")).toEqual([key]);
    expect(await redis?.get(key)).toBe("4");
    const ttl = (await redis?.pttl(key)) ?? 0;
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(10_000);
    expect(first.warn).not.toHaveBeenCalled();
    expect(second.warn).not.toHaveBeenCalled();
  });

  it("another IP has its own shared counter and is not limited by the first", async () => {
    const first = await loadAuth(REDIS_URL);
    const second = await loadAuth(REDIS_URL);
    await signIn(first.auth, "198.51.100.3");
    await signIn(first.auth, "198.51.100.3");
    await signIn(second.auth, "198.51.100.3");
    await signIn(second.auth, "198.51.100.3");

    const other = await signIn(second.auth, "198.51.100.4");

    expect(other.status).toBe(401);
  });

  it("with Redis down sign-in is still served (not 500) and the 4th request is 429 through the in-process fallback", async () => {
    const { auth, warn } = await loadAuth(DEAD_REDIS_URL);

    const responses = [
      await signIn(auth, "198.51.100.5"),
      await signIn(auth, "198.51.100.5"),
      await signIn(auth, "198.51.100.5"),
      await signIn(auth, "198.51.100.5"),
    ];

    expect(responses.map((response) => response.status)).toEqual([
      401, 401, 401, 429,
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe(
      "[AUTH] Redis rate limit store failed, using in-process limiter",
    );
  });
});

describe("ban and revoke with REDIS_URL set", () => {
  beforeEach(() => {
    vi.stubEnv("REDIS_URL", REDIS_URL);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("revoke sessions and ban both succeed, because secondaryStorage stays unset", async () => {
    vi.resetModules();
    const { auth } = await loadAuth(REDIS_URL);
    const { prisma } = await import("@/shared/lib/prisma");
    const { createOrganization, createSession, createUser, resetDatabase } =
      await import("@/test/integration/database");
    const { banUserCommand } =
      await import("@/features/users/services/commands/ban-user-command");
    const { revokeUserSessionsCommand } =
      await import("@/features/users/services/commands/revoke-user-sessions-command");
    await resetDatabase();
    const a1 = await createUser({ email: "a1@org1.example", role: "admin" });
    const u1 = await createUser({ email: "u1@org1.example" });
    const org = await createOrganization({
      name: "Org 1",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [
        { userId: a1.id, role: "member" },
        { userId: u1.id, role: "member" },
      ],
    });
    const a1Session = await createSession({
      userId: a1.id,
      activeOrganizationId: org.id,
    });
    const { token } = await prisma.session.findUniqueOrThrow({
      where: { id: a1Session.id },
      select: { token: true },
    });
    const cookie = await serializeSignedCookie(
      "better-auth.session_token",
      token,
      process.env.BETTER_AUTH_SECRET ?? "",
    );
    headerStore.current = new Headers({ cookie: cookie.split(";")[0] ?? "" });
    await createSession({ userId: u1.id, activeOrganizationId: org.id });

    expect(
      (auth.options as BetterAuthOptions).secondaryStorage,
    ).toBeUndefined();
    const revoked = await revokeUserSessionsCommand({ userId: u1.id });
    expect(revoked).toEqual({ success: true, data: { userId: u1.id } });
    expect(await prisma.session.count({ where: { userId: u1.id } })).toBe(0);

    await createSession({ userId: u1.id, activeOrganizationId: org.id });
    const banned = await banUserCommand({ userId: u1.id, reason: "abuse" });
    expect(banned).toMatchObject({ success: true });
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: u1.id },
        select: { banned: true },
      }),
    ).toEqual({ banned: true });
    expect(await prisma.session.count({ where: { userId: u1.id } })).toBe(0);
    await prisma.$disconnect();
  });
});
