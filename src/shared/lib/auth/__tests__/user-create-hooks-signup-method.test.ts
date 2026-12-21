import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SignupHandlerInput } from "../signup-handlers";

const { mockPrisma, mockEnv, received } = vi.hoisted(() => ({
  mockPrisma: {
    member: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
  received: [] as SignupHandlerInput[],
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("better-auth/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth/api")>()),
  getOAuthState: async () => null,
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  gatoConfig: {},
  authPlugins: [],
  auditSinks: [],
  signupFieldDefinitions: [],
  signupHandlers: [
    {
      module: "probe",
      value: async (input: SignupHandlerInput) => {
        received.push(input);
      },
    },
  ],
  moduleEvents: [],
  moduleCommandHooks: [],
  moduleSubscribers: [],
}));

import { userCreateAfter } from "../user-create-hooks";
import { rememberSignupMembership } from "../signup-membership-context";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type AfterArgs = Parameters<typeof userCreateAfter>;

async function signUpThrough(path: string): Promise<SignupHandlerInput[]> {
  const context = { path, params: {}, query: {}, body: {} };
  rememberSignupMembership(context, {
    action: "join",
    organizationId: ORG_ID,
    role: "member",
  });
  await userCreateAfter(
    {
      id: USER_ID,
      email: "new@example.com",
      name: "new",
      emailVerified: true,
      createdAt: new Date("2026-12-20T10:00:00.000Z"),
      updatedAt: new Date("2026-12-20T10:00:00.000Z"),
    } as AfterArgs[0],
    context as unknown as AfterArgs[1],
  );
  return received;
}

beforeEach(() => {
  vi.resetAllMocks();
  received.length = 0;
  mockPrisma.member.create.mockResolvedValue({ id: "member-1" });
});

describe("the sign-up method a handler gets", () => {
  it("is magic-link for a user created by /magic-link/verify", async () => {
    const calls = await signUpThrough("/magic-link/verify");

    expect(calls.map((call) => call.method)).toEqual([{ kind: "magic-link" }]);
  });

  it("stays password for /sign-up/email", async () => {
    const calls = await signUpThrough("/sign-up/email");

    expect(calls.map((call) => call.method)).toEqual([{ kind: "password" }]);
  });

  it("hands the handler the user and the organization of a magic-link sign-up", async () => {
    const calls = await signUpThrough("/magic-link/verify");

    expect(calls).toEqual([
      {
        userId: USER_ID,
        organizationId: ORG_ID,
        values: {},
        method: { kind: "magic-link" },
        invitationId: null,
      },
    ]);
  });
});
