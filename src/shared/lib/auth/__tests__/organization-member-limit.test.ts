// @vitest-environment node
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { serializeSignedCookie } from "better-call";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { testId } from "@/test/ids";

const { mockEnv, config } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  } as Record<string, unknown>,
  config: { current: {} as Record<string, unknown> },
}));

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return config.current;
  },
  env: mockEnv,
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
}));
vi.mock("@/gato.config", () => ({
  get default() {
    return config.current;
  },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {}, authPrisma: {} }));

const SECRET = "s".repeat(32);
const ORG = testId("org-a");
const INVITEE = testId("invitee");
const INVITATION = testId("invitation");
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const FAR_FUTURE = new Date("2100-01-01T00:00:00.000Z");

type Rows = Record<string, Record<string, unknown>[]>;

function user(id: string, email: string) {
  return {
    id,
    email,
    name: email,
    emailVerified: true,
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

function worldWithMembers(count: number): Rows {
  const memberIds = Array.from({ length: count }, (_unused, index) =>
    testId(`member-${index}`),
  );
  const session = (token: string, userId: string) => ({
    id: testId(token),
    token,
    userId,
    expiresAt: FAR_FUTURE,
    createdAt: CREATED,
    updatedAt: CREATED,
    activeOrganizationId: ORG,
  });
  return {
    user: [
      ...memberIds.map((id, index) => user(id, `member-${index}@a.example`)),
      user(INVITEE, "invitee@a.example"),
    ],
    session: [
      session("owner-token", memberIds[0] ?? ""),
      session("invitee-token", INVITEE),
    ],
    account: [],
    verification: [],
    organization: [{ id: ORG, name: "Org A", slug: "a", createdAt: CREATED }],
    member: memberIds.map((userId, index) => ({
      id: testId(`membership-${index}`),
      organizationId: ORG,
      userId,
      role: index === 0 ? "owner" : "member",
      createdAt: CREATED,
    })),
    invitation: [
      {
        id: INVITATION,
        organizationId: ORG,
        inviterId: memberIds[0],
        email: "invitee@a.example",
        role: "member",
        status: "pending",
        expiresAt: FAR_FUTURE,
        createdAt: CREATED,
      },
    ],
  };
}

async function call(
  gatoConfig: Record<string, unknown>,
  rows: Rows,
  token: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  config.current = gatoConfig;
  vi.resetModules();
  const { auth } = await import("../index");
  const organizationPlugin = (auth.options as BetterAuthOptions).plugins?.find(
    ({ id }) => id === "organization",
  );
  const probe = betterAuth({
    secret: SECRET,
    baseURL: "http://localhost:3000",
    database: memoryAdapter(rows),
    advanced: { database: { generateId: "uuid" } },
    rateLimit: { enabled: false },
    plugins: organizationPlugin === undefined ? [] : [organizationPlugin],
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    SECRET,
  );
  const response = await probe.handler(
    new Request(`http://localhost:3000/api/auth/organization/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        cookie: cookie.split(";")[0] ?? "",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return {
    status: response.status,
    json: (await response.json()) as Record<string, unknown>,
  };
}

function accept(gatoConfig: Record<string, unknown>, rows: Rows) {
  return call(gatoConfig, rows, "invitee-token", "accept-invitation", {
    invitationId: INVITATION,
  });
}

beforeEach(() => {
  config.current = {};
});

describe("accepting an invitation under the organization member limit", () => {
  it("lets the 101st member in without a setting", async () => {
    const rows = worldWithMembers(100);

    expect((await accept({}, rows)).status).toBe(200);

    expect(rows.member).toHaveLength(101);
  });

  it("refuses the third member with a limit of 2 and leaves the invitation pending", async () => {
    const rows = worldWithMembers(2);

    expect(
      await accept({ auth: { organizationMemberLimit: 2 } }, rows),
    ).toMatchObject({
      status: 403,
      json: { code: "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED" },
    });

    expect(rows.member).toHaveLength(2);
    expect(rows.invitation?.[0]?.status).toBe("pending");
  });

  it("lets the second member in with a limit of 2", async () => {
    const rows = worldWithMembers(1);

    expect(
      (await accept({ auth: { organizationMemberLimit: 2 } }, rows)).status,
    ).toBe(200);

    expect(rows.member).toHaveLength(2);
  });
});

describe("the page size of member lists", () => {
  it.each([
    ["the default limit", {}],
    ["a limit of 2", { auth: { organizationMemberLimit: 2 } }],
    ["a limit of 5000", { auth: { organizationMemberLimit: 5000 } }],
  ])(
    "list-members returns 100 of 101 members with %s",
    async (_case, gatoConfig) => {
      const { status, json } = await call(
        gatoConfig,
        worldWithMembers(101),
        "owner-token",
        "list-members",
      );

      expect(status).toBe(200);
      expect(json.members).toHaveLength(100);
      expect(json.total).toBe(101);
    },
  );

  it("get-full-organization returns 100 of 101 members", async () => {
    const { status, json } = await call(
      {},
      worldWithMembers(101),
      "owner-token",
      "get-full-organization",
    );

    expect(status).toBe(200);
    expect(json.members).toHaveLength(100);
  });
});
