import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SignupFieldDefinition } from "@/shared/lib/modules/signup-fields";

const { mockPrisma, mockEnv, mockGetOAuthState, registry } = vi.hoisted(() => ({
  mockPrisma: {
    invitation: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    organization: { findFirst: vi.fn(), create: vi.fn() },
    member: { create: vi.fn(), findFirst: vi.fn() },
    user: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
  mockGetOAuthState: vi.fn(),
  registry: {
    definitions: [] as {
      module: string;
      value: readonly SignupFieldDefinition[];
    }[],
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("better-auth/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth/api")>()),
  getOAuthState: mockGetOAuthState,
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  gatoConfig: {},
  authPlugins: [],
  auditSinks: [],
  get signupFieldDefinitions() {
    return registry.definitions;
  },
  signupHandlers: [],
  moduleEvents: [],
  moduleCommandHooks: [],
  moduleSubscribers: [],
}));

import { userCreateBefore } from "../user-create-hooks";

type BeforeContext = Parameters<typeof userCreateBefore>[1];
type BeforeUser = Parameters<typeof userCreateBefore>[0];

const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INV_A_ID = "11111111-1111-4111-8111-111111111111";

const INV_A = {
  id: INV_A_ID,
  organizationId: ORG_A,
  email: "new@example.com",
  role: "member",
  status: "pending",
  expiresAt: new Date("2099-12-24T00:00:00.000Z"),
  createdAt: new Date("2026-12-10T00:00:00.000Z"),
};

const SIGNUP_DISABLED = {
  status: "FORBIDDEN",
  body: { code: "SIGNUP_DISABLED", message: "Sign-up is disabled" },
};

const REQUIRED_COMPANY: SignupFieldDefinition = {
  id: "fixture.company",
  kind: "text",
  label: "fixture.company-label",
  required: true,
};

const OPTIONAL_NEWSLETTER: SignupFieldDefinition = {
  id: "fixture.newsletter",
  kind: "checkbox",
  label: "fixture.newsletter-label",
  required: false,
};

const verifiedUser = {
  email: "new@example.com",
  name: "Nowy",
  emailVerified: true,
  image: null,
  createdAt: new Date("2026-12-17T10:00:00.000Z"),
  updatedAt: new Date("2026-12-17T10:00:00.000Z"),
} as unknown as BeforeUser;

function endpointContext(path: string, body: unknown = {}): BeforeContext {
  return {
    path,
    body,
    params: path.startsWith("/callback/") ? { id: "google" } : {},
    query: {},
    headers: undefined,
  } as unknown as BeforeContext;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

beforeEach(() => {
  vi.resetAllMocks();
  mockEnv.AUTH_PUBLIC_SIGNUP = true;
  mockEnv.MULTI_ORG = false;
  registry.definitions = [];
  mockGetOAuthState.mockResolvedValue(null);
  mockPrisma.invitation.findMany.mockResolvedValue([]);
  mockPrisma.invitation.findFirst.mockResolvedValue(null);
  mockPrisma.organization.findFirst.mockResolvedValue({ id: ORG_A });
});

describe("userCreateBefore while a required sign-up field exists", () => {
  beforeEach(() => {
    registry.definitions = [
      { module: "fixture", value: [REQUIRED_COMPANY, OPTIONAL_NEWSLETTER] },
    ];
  });

  it.each(["/magic-link/verify", "/sign-in/email-otp", "/sign-in/social"])(
    "refuses a public self-service creation at %s with SIGNUP_DISABLED, since that path collects no fields",
    async (path) => {
      const error = await rejection(
        userCreateBefore(verifiedUser, endpointContext(path)),
      );

      expect(error).toMatchObject(SIGNUP_DISABLED);
    },
  );

  it("refuses an invited verified address at /magic-link/verify too", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    mockPrisma.invitation.findMany.mockResolvedValue([INV_A]);
    mockPrisma.invitation.findFirst.mockResolvedValue(INV_A);

    const error = await rejection(
      userCreateBefore(verifiedUser, endpointContext("/magic-link/verify")),
    );

    expect(error).toMatchObject(SIGNUP_DISABLED);
  });

  it("still lets /sign-up/email through, where the fields are validated", async () => {
    const error = await rejection(
      userCreateBefore(
        verifiedUser,
        endpointContext("/sign-up/email", { email: "new@example.com" }),
      ),
    );

    expect(error).toBeNull();
  });

  it("still lets the OAuth callback through, where the fields arrive in the server context", async () => {
    const error = await rejection(
      userCreateBefore(verifiedUser, endpointContext("/callback/google")),
    );

    expect(error).toBeNull();
  });

  it("still lets an admin-created user through", async () => {
    const error = await rejection(
      userCreateBefore(verifiedUser, endpointContext("/admin/create-user")),
    );

    expect(error).toBeNull();
  });
});

describe("userCreateBefore without a required sign-up field", () => {
  it("lets a public /magic-link/verify creation through when every field is optional", async () => {
    registry.definitions = [
      { module: "fixture", value: [OPTIONAL_NEWSLETTER] },
    ];

    const error = await rejection(
      userCreateBefore(verifiedUser, endpointContext("/magic-link/verify")),
    );

    expect(error).toBeNull();
  });

  it("lets a public /sign-in/email-otp creation through when no module declares fields", async () => {
    const error = await rejection(
      userCreateBefore(verifiedUser, endpointContext("/sign-in/email-otp")),
    );

    expect(error).toBeNull();
  });
});
