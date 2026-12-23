import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { captureLogs, type LogCapture } from "@/test/logs";

const { mockPrisma, mockEnv, database, handlerCalls } = vi.hoisted(() => ({
  mockPrisma: {
    member: { create: vi.fn() },
    invitation: { update: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
  database: {
    joinFailure: null as unknown,
    undoFailure: null as unknown,
    deletedUsers: [] as unknown[],
    otherWrites: [] as string[],
  },
  handlerCalls: [] as unknown[],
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
      value: async (input: unknown) => {
        handlerCalls.push(input);
      },
    },
  ],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { userCreateAfter } from "../user-create-hooks";
import { rememberSignupMembership } from "../signup-membership-context";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INVITATION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

type AfterArgs = Parameters<typeof userCreateAfter>;

let logs: LogCapture;

function databaseError(code: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(`failed with ${code}`, {
    code,
    clientVersion: "7.4.2",
  });
}

const transactionClient = {
  $queryRaw: async () => [{ id: USER_ID }],
  member: {
    count: async () => 0,
    findFirst: async () => null,
    findMany: async () => [],
  },
  user: {
    deleteMany: async (args: unknown) => {
      database.deletedUsers.push(args);
      return { count: 1 };
    },
  },
  invitation: {
    updateMany: async () => {
      database.otherWrites.push("invitation");
      return { count: 1 };
    },
  },
  organization: {
    delete: async () => {
      database.otherWrites.push("organization");
    },
  },
};

async function rejectionOfSignUp(invitationId?: string): Promise<unknown> {
  const context = { path: "/sign-up/email" };
  rememberSignupMembership(context, {
    action: "join",
    organizationId: ORG_ID,
    role: "member",
    ...(invitationId === undefined ? {} : { invitationId }),
  });
  try {
    await userCreateAfter(
      {
        id: USER_ID,
        email: "ada@example.com",
        name: "Ada",
        emailVerified: false,
        createdAt: new Date("2026-12-19T00:00:00.000Z"),
        updatedAt: new Date("2026-12-19T00:00:00.000Z"),
      } as AfterArgs[0],
      context as unknown as AfterArgs[1],
    );
  } catch (error) {
    return error;
  }
  return null;
}

function errorLogs() {
  return logs.records
    .filter(({ level }) => level === "error")
    .map(({ message, attributes }) => ({ message, attributes }));
}

beforeEach(() => {
  vi.resetAllMocks();
  database.joinFailure = null;
  database.undoFailure = null;
  database.deletedUsers.length = 0;
  database.otherWrites.length = 0;
  handlerCalls.length = 0;
  mockPrisma.member.create.mockImplementation(async () => {
    throw database.joinFailure;
  });
  mockPrisma.$transaction.mockImplementation(async (work: unknown) => {
    if (typeof work !== "function") {
      await Promise.allSettled(work as Promise<unknown>[]);
      throw database.joinFailure;
    }
    if (database.undoFailure !== null) {
      throw database.undoFailure;
    }
    return work(transactionClient);
  });
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("a sign-up with an invitation that is no longer pending", () => {
  it("answers INVITATION_INVALID and removes only the new user", async () => {
    database.joinFailure = databaseError("P2025");

    const error = await rejectionOfSignUp(INVITATION_ID);

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      body: { code: "INVITATION_INVALID" },
    });
    expect(database.deletedUsers).toMatchObject([{ where: { id: USER_ID } }]);
    expect(database.otherWrites).toEqual([]);
    expect(handlerCalls).toEqual([]);
    expect(errorLogs()).toEqual([]);
  });

  it("answers INVITATION_INVALID and logs a failed clean-up without the address", async () => {
    database.joinFailure = databaseError("P2025");
    database.undoFailure = databaseError("P2034");

    const error = await rejectionOfSignUp(INVITATION_ID);

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      body: { code: "INVITATION_INVALID" },
    });
    expect(errorLogs()).toEqual([
      {
        message: "[AUTH] Failed sign-up could not be undone",
        attributes: { userId: USER_ID, err: "PrismaClientKnownRequestError" },
      },
    ]);
    expect(handlerCalls).toEqual([]);
  });
});

describe("a sign-up whose join fails for another reason", () => {
  it.each(["P2002", "P2003", "P2028", "P2034", "P1001"])(
    "with an invitation: %s reaches the caller unchanged and every user is kept",
    async (code) => {
      const failure = databaseError(code);
      database.joinFailure = failure;

      expect(await rejectionOfSignUp(INVITATION_ID)).toBe(failure);
      expect(database.deletedUsers).toEqual([]);
      expect(handlerCalls).toEqual([]);
    },
  );

  it.each(["P2025", "P2003"])(
    "without an invitation: %s reaches the caller unchanged and every user is kept",
    async (code) => {
      const failure = databaseError(code);
      database.joinFailure = failure;

      expect(await rejectionOfSignUp()).toBe(failure);
      expect(database.deletedUsers).toEqual([]);
      expect(handlerCalls).toEqual([]);
    },
  );

  it("with an invitation: an error from outside the database that carries the code P2025 reaches the caller unchanged", async () => {
    const failure = Object.assign(new Error("not a database error"), {
      code: "P2025",
    });
    database.joinFailure = failure;

    expect(await rejectionOfSignUp(INVITATION_ID)).toBe(failure);
    expect(database.deletedUsers).toEqual([]);
  });
});
