import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv, mockSendEmail } = vi.hoisted(() => ({
  mockPrisma: {
    user: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    account: { findFirst: vi.fn(), findMany: vi.fn() },
    session: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    organization: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    member: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    invitation: { findFirst: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: true,
    ADMIN_IMPERSONATION: false,
  },
  mockSendEmail: vi.fn(),
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));
vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail: mockSendEmail,
}));

import { auth } from "../index";

const PASSWORD = "password123";
const EMAIL = "caller@example.com";
const ORIGIN = "http://localhost:3000";
const now = new Date();

async function stubUser(overrides: { banned: boolean }) {
  const context = await auth.$context;
  const user = {
    id: "user-1",
    name: "Caller",
    email: EMAIL,
    emailVerified: true,
    role: "user",
    banned: overrides.banned,
    banReason: null,
    banExpires: null,
    createdAt: now,
    updatedAt: now,
  };
  const account = {
    id: "acc-1",
    userId: user.id,
    accountId: user.id,
    providerId: "credential",
    password: await context.password.hash(PASSWORD),
    createdAt: now,
    updatedAt: now,
  };
  mockPrisma.user.findFirst.mockResolvedValue(user);
  mockPrisma.user.findUnique.mockResolvedValue(user);
  mockPrisma.account.findMany.mockResolvedValue([account]);
  mockPrisma.account.findFirst.mockResolvedValue(account);
  mockPrisma.session.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      ...data,
      id: "sess-1",
    }),
  );
  mockPrisma.member.findFirst.mockResolvedValue(null);
  mockPrisma.member.findMany.mockResolvedValue([]);
}

async function createOrganization(cookie: string) {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/organization/create`, {
      method: "POST",
      headers: {
        cookie,
        origin: ORIGIN,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Acme", slug: "acme" }),
    }),
  );
}

describe("a stale session on an authoritative endpoint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockEnv.MULTI_ORG = true;
  });

  it("returns 401 with the SESSION_EXPIRED code and the English message when there is no session cookie", async () => {
    const response = await createOrganization("");

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "SESSION_EXPIRED",
      message: "Session expired",
    });
    expect(mockPrisma.organization.create).not.toHaveBeenCalled();
  });

  it("returns 401 with the SESSION_EXPIRED code when the session row is gone", async () => {
    await stubUser({ banned: false });
    const { headers } = await auth.api.signInEmail({
      body: { email: EMAIL, password: PASSWORD },
      returnHeaders: true,
    });
    const cookie = headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ");
    mockPrisma.session.findFirst.mockResolvedValue(null);
    mockPrisma.session.findUnique.mockResolvedValue(null);

    const response = await createOrganization(cookie);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "SESSION_EXPIRED",
      message: "Session expired",
    });
    expect(mockPrisma.organization.create).not.toHaveBeenCalled();
  });
});

describe("sign-in of a banned user", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockEnv.MULTI_ORG = true;
  });

  it("is refused with the BANNED_USER code and the neutral English message", async () => {
    await stubUser({ banned: true });

    await expect(
      auth.api.signInEmail({ body: { email: EMAIL, password: PASSWORD } }),
    ).rejects.toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: {
        code: "BANNED_USER",
        message: "This account is suspended. Contact the administrator.",
      },
    });
  });

  it("does not create a session for the banned user", async () => {
    await stubUser({ banned: true });

    await auth.api
      .signInEmail({ body: { email: EMAIL, password: PASSWORD } })
      .catch(() => null);

    expect(mockPrisma.session.create).not.toHaveBeenCalled();
  });
});
