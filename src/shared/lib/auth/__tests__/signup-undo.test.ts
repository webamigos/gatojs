import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { captureLogs, type LogCapture } from "@/test/logs";

const { mockPrisma, mockEnv } = vi.hoisted(() => ({
  mockPrisma: {
    member: { create: vi.fn() },
    invitation: { updateMany: vi.fn() },
    organization: { delete: vi.fn() },
    user: { delete: vi.fn(), deleteMany: vi.fn() },
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  gatoConfig: {},
  authPlugins: [],
  auditSinks: [],
  signupFieldDefinitions: [],
  signupHandlers: [
    {
      module: "fixture",
      value: async () => {
        throw new Error("handler down");
      },
    },
  ],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { undoSignup } from "../signup-undo";
import { userCreateAfter } from "../user-create-hooks";
import { rememberSignupMembership } from "../signup-membership-context";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type AfterArgs = Parameters<typeof userCreateAfter>;

let logs: LogCapture;

function connectionLost(): Prisma.PrismaClientUnknownRequestError {
  return new Prisma.PrismaClientUnknownRequestError("Connection terminated", {
    clientVersion: "7.4.2",
  });
}

function undoFailures() {
  return logs.records
    .filter(
      (record) =>
        record.level === "error" &&
        record.message === "[AUTH] Failed sign-up could not be undone",
    )
    .map((record) => record.attributes);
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
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("undoSignup when the undo transaction fails", () => {
  it("resolves and logs one error with the user id and the error name", async () => {
    mockPrisma.$transaction.mockRejectedValue(connectionLost());

    await expect(
      undoSignup({
        userId: USER_ID,
        membership: {
          action: "create",
          organizationName: "Ada",
          role: "owner",
        },
        applied: { organizationId: ORG_ID, memberId: null },
      }),
    ).resolves.toBeUndefined();

    expect(undoFailures()).toEqual([
      { userId: USER_ID, err: "PrismaClientUnknownRequestError" },
    ]);
  });

  it("logs unknown as the error name when the transaction rejects with a non-Error value", async () => {
    mockPrisma.$transaction.mockRejectedValue("socket closed");

    await expect(
      undoSignup({
        userId: USER_ID,
        membership: {
          action: "join",
          organizationId: ORG_ID,
          role: "member",
          invitationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        },
        applied: { organizationId: ORG_ID, memberId: "member-1" },
      }),
    ).resolves.toBeUndefined();

    expect(undoFailures()).toEqual([{ userId: USER_ID, err: "unknown" }]);
  });

  it("logs nothing when the transaction succeeds", async () => {
    mockPrisma.$transaction.mockResolvedValue(undefined);

    await undoSignup({
      userId: USER_ID,
      membership: { action: "join", organizationId: ORG_ID, role: "member" },
      applied: { organizationId: ORG_ID, memberId: "member-1" },
    });

    expect(undoFailures()).toEqual([]);
  });
});

describe("userCreateAfter when a handler fails and the undo fails too", () => {
  it("still rejects with SIGNUP_HANDLER_FAILED and logs the failed undo", async () => {
    mockPrisma.member.create.mockResolvedValue({ id: "member-1" });
    mockPrisma.$transaction.mockRejectedValue(connectionLost());
    const context = { path: "/sign-up/email" };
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
          emailVerified: false,
          createdAt: new Date("2026-12-19T00:00:00.000Z"),
          updatedAt: new Date("2026-12-19T00:00:00.000Z"),
        } as AfterArgs[0],
        context as unknown as AfterArgs[1],
      ),
    );

    expect(error).toMatchObject({ body: { code: "SIGNUP_HANDLER_FAILED" } });
    expect(undoFailures()).toEqual([
      { userId: USER_ID, err: "PrismaClientUnknownRequestError" },
    ]);
  });
});
