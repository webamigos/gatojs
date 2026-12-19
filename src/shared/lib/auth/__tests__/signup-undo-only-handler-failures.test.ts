import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs, type LogCapture } from "@/test/logs";

const { mockPrisma, mockEnv, oauthState } = vi.hoisted(() => ({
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
  oauthState: { lookup: vi.fn() },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("better-auth/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth/api")>()),
  getOAuthState: () => oauthState.lookup(),
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  gatoConfig: {},
  authPlugins: [],
  auditSinks: [],
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { userCreateAfter } from "../user-create-hooks";
import { rememberSignupMembership } from "../signup-membership-context";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type AfterArgs = Parameters<typeof userCreateAfter>;

let logs: LogCapture;

beforeEach(() => {
  vi.resetAllMocks();
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

describe("userCreateAfter when reading the sign-up values fails before any handler runs", () => {
  it("rejects with the lookup error itself and leaves the new user and membership in place", async () => {
    const lookupFailure = new Error("state lookup failed");
    oauthState.lookup.mockRejectedValue(lookupFailure);
    mockPrisma.member.create.mockResolvedValue({ id: "member-1" });
    mockPrisma.$transaction.mockRejectedValue(new Error("undo reached"));
    const context = { path: "/callback/google", params: { id: "google" } };
    rememberSignupMembership(context, {
      action: "join",
      organizationId: ORG_ID,
      role: "member",
    });

    const error = await rejection(
      userCreateAfter(
        {
          id: USER_ID,
          email: "ada@example.com",
          name: "Ada",
          emailVerified: true,
          createdAt: new Date("2026-12-19T00:00:00.000Z"),
          updatedAt: new Date("2026-12-19T00:00:00.000Z"),
        } as AfterArgs[0],
        context as unknown as AfterArgs[1],
      ),
    );

    expect(error).toBe(lookupFailure);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(
      logs.records.filter(
        (record) =>
          record.message === "[AUTH] Failed sign-up could not be undone",
      ),
    ).toEqual([]);
  });
});
