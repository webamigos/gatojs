import { beforeEach, describe, expect, it, vi } from "vitest";
import { testId } from "@/test/ids";

const { mockPrisma, mockEnv } = vi.hoisted(() => ({
  mockPrisma: {
    user: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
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
    organization: { findFirst: vi.fn(), findUnique: vi.fn() },
    member: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      delete: vi.fn(),
    },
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
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));

import { auth } from "../index";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "password123";
const ADMIN_EMAIL = "admin@example.com";
const now = new Date();

const MESSAGES = {
  pl: { code: "core.invalid-input", message: "Nieprawidłowe dane" },
  en: { code: "core.invalid-input", message: "Invalid data" },
};

function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

function get(
  pathWithQuery: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${pathWithQuery}`, {
      method: "GET",
      headers: { origin: ORIGIN, ...headers },
    }),
  );
}

function databaseReads(): unknown[] {
  return [
    ...mockPrisma.session.findFirst.mock.calls,
    ...mockPrisma.session.findUnique.mock.calls,
    ...mockPrisma.session.findMany.mock.calls,
    ...mockPrisma.user.findFirst.mock.calls,
    ...mockPrisma.user.findUnique.mock.calls,
    ...mockPrisma.member.findFirst.mock.calls,
    ...mockPrisma.invitation.findFirst.mock.calls,
  ];
}

async function signedInAdminCookie(): Promise<string> {
  const context = await auth.$context;
  const admin = {
    id: testId("admin"),
    name: "Admin",
    email: ADMIN_EMAIL,
    emailVerified: true,
    role: "admin",
    banned: false,
    banReason: null,
    banExpires: null,
    createdAt: now,
    updatedAt: now,
  };
  const account = {
    id: testId("admin-account"),
    userId: admin.id,
    accountId: admin.id,
    providerId: "credential",
    password: await context.password.hash(PASSWORD),
    createdAt: now,
    updatedAt: now,
  };
  const target = {
    ...admin,
    id: testId("target"),
    email: "target@example.com",
    role: "user",
  };
  const byId = async (args: { where?: { id?: unknown } } | undefined) =>
    args?.where?.id === target.id ? target : admin;
  mockPrisma.user.findFirst.mockImplementation(byId);
  mockPrisma.user.findUnique.mockImplementation(byId);
  mockPrisma.account.findMany.mockResolvedValue([account]);
  mockPrisma.account.findFirst.mockResolvedValue(account);
  mockPrisma.session.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      ...data,
      id: testId("admin-session"),
    }),
  );
  mockPrisma.member.findFirst.mockResolvedValue(null);
  mockPrisma.member.findMany.mockResolvedValue([]);
  const { headers } = await auth.api.signInEmail({
    body: { email: ADMIN_EMAIL, password: PASSWORD },
    returnHeaders: true,
  });
  return headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");
}

beforeEach(() => {
  vi.resetAllMocks();
  mockEnv.MULTI_ORG = true;
});

describe("malformed ids on /organization/remove-member", () => {
  it('memberIdOrEmail "m1" gets 400 with the Polish invalid-input text by default', async () => {
    const response = await post("/organization/remove-member", {
      memberIdOrEmail: "m1",
      organizationId: testId("org-a"),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.pl);
  });

  it('memberIdOrEmail "m1" gets the English text for a request in en (cookie)', async () => {
    const response = await post(
      "/organization/remove-member",
      { memberIdOrEmail: "m1", organizationId: testId("org-a") },
      { cookie: "NEXT_LOCALE=en" },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.en);
  });

  it('memberIdOrEmail "m1" gets the English text for a request from an /en page', async () => {
    const response = await post(
      "/organization/remove-member",
      { memberIdOrEmail: "m1", organizationId: testId("org-a") },
      { referer: `${ORIGIN}/en/organization` },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.en);
  });

  it("an email as memberIdOrEmail reaches better-auth, which answers the missing session", async () => {
    const response = await post("/organization/remove-member", {
      memberIdOrEmail: "ala@example.com",
      organizationId: testId("org-a"),
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "SESSION_EXPIRED",
      message: "Session expired",
    });
  });
});

describe("malformed ids on /admin/ban-user", () => {
  it('userId "user-1" without a session gets 400 before any session lookup', async () => {
    const response = await post("/admin/ban-user", { userId: "user-1" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.pl);
    expect(databaseReads()).toEqual([]);
  });

  it('userId "user-1" from a signed-in admin gets 400 and no user row is read', async () => {
    const cookie = await signedInAdminCookie();
    mockPrisma.user.findFirst.mockClear();
    mockPrisma.user.findUnique.mockClear();
    mockPrisma.session.findFirst.mockClear();
    mockPrisma.session.findUnique.mockClear();
    mockPrisma.session.findMany.mockClear();
    mockPrisma.member.findFirst.mockClear();
    mockPrisma.invitation.findFirst.mockClear();

    const response = await post(
      "/admin/ban-user",
      { userId: "user-1" },
      { cookie: `${cookie}; NEXT_LOCALE=en` },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.en);
    expect(databaseReads()).toEqual([]);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it("a well-formed id of another user gets better-auth's normal answer for an admin", async () => {
    const cookie = await signedInAdminCookie();

    const response = await post(
      "/admin/ban-user",
      { userId: testId("target") },
      { cookie },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).not.toMatchObject({
      code: "core.invalid-input",
    });
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
});

describe("null and absent ids", () => {
  it("set-active with organizationId null passes the guard and meets the session check", async () => {
    const response = await post("/organization/set-active", {
      organizationId: null,
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "SESSION_EXPIRED",
      message: "Session expired",
    });
  });

  it('set-active with organizationId "org-a" is stopped by the guard', async () => {
    const response = await post("/organization/set-active", {
      organizationId: "org-a",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.pl);
    expect(databaseReads()).toEqual([]);
  });
});

describe("malformed query ids", () => {
  it.each([
    "/organization/list-members?organizationId=x",
    "/organization/list-invitations?organizationId=x",
    "/organization/get-full-organization?organizationId=x",
    `/organization/get-active-member-role?organizationId=${testId("org-a")}&userId=y`,
    "/admin/get-user?id=x",
  ])("GET %s gets 400 in Polish before any read", async (pathWithQuery) => {
    const response = await get(pathWithQuery);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.pl);
    expect(databaseReads()).toEqual([]);
  });

  it("GET /admin/get-user?id=x gets the English text in en", async () => {
    const response = await get("/admin/get-user?id=x", {
      cookie: "NEXT_LOCALE=en",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.en);
    expect(databaseReads()).toEqual([]);
  });

  it.each([
    `/organization/list-members?organizationId=${testId("org-a")}`,
    `/organization/get-active-member-role?organizationId=${testId("org-a")}&userId=${testId("user")}`,
    `/admin/get-user?id=${testId("user")}`,
  ])("GET %s with well-formed ids passes the guard", async (pathWithQuery) => {
    const response = await get(pathWithQuery);

    expect(response.status).not.toBe(400);
    expect(await response.text()).not.toContain("core.invalid-input");
  });
});

describe("upper-case ids, rejected because better-auth compares ids as strings", () => {
  it.each([
    [
      "/organization/update-member-role",
      {
        memberId: "87590A0B-B019-8FE3-A98A-A0A463001A0D",
        role: "admin",
      },
    ],
    [
      "/organization/delete",
      { organizationId: "87590A0B-B019-8FE3-A98A-A0A463001A0D" },
    ],
    ["/admin/ban-user", { userId: "87590A0B-B019-8FE3-A98A-A0A463001A0D" }],
  ])("POST %s gets 400 before any read", async (path, body) => {
    const response = await post(path, body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.pl);
    expect(databaseReads()).toEqual([]);
  });

  it("GET /admin/get-user with an upper-case id gets 400 in English for en", async () => {
    const response = await get(
      "/admin/get-user?id=87590A0B-B019-8FE3-A98A-A0A463001A0D",
      { cookie: "NEXT_LOCALE=en" },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.en);
    expect(databaseReads()).toEqual([]);
  });

  it("POST /admin/ban-user with the lower-case id passes the guard", async () => {
    const response = await post("/admin/ban-user", {
      userId: "87590a0b-b019-8fe3-a98a-a0a463001a0d",
    });

    expect(response.status).not.toBe(400);
    expect(await response.text()).not.toContain("core.invalid-input");
  });
});

describe("list filters by id", () => {
  it.each([
    "/admin/list-users?filterField=id&filterValue=x",
    "/admin/list-users?filterField=id&filterValue=87590A0B-B019-8FE3-A98A-A0A463001A0D",
    "/organization/list-members?filterField=userId&filterValue=x",
  ])("GET %s gets 400 before any read", async (pathWithQuery) => {
    const response = await get(pathWithQuery);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject(MESSAGES.pl);
    expect(databaseReads()).toEqual([]);
  });

  it.each([
    "/admin/list-users?filterField=email&filterValue=x",
    "/organization/list-members?filterField=email&filterValue=x",
    "/admin/list-users?filterField=id&filterValue=87590a0b-b019-8fe3-a98a-a0a463001a0d",
  ])("GET %s passes the guard", async (pathWithQuery) => {
    const response = await get(pathWithQuery);

    expect(response.status).not.toBe(400);
    expect(await response.text()).not.toContain("core.invalid-input");
  });
});
