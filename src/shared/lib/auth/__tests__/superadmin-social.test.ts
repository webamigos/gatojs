import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GenericEndpointContext } from "better-auth";

const { users } = vi.hoisted(() => ({
  users: new Map<string, { id: string; email: string; role: string }>(),
}));

function findUser(args: { where?: { id?: unknown } } | undefined) {
  const id = args?.where?.id;
  return typeof id === "string" ? (users.get(id) ?? null) : null;
}

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async (args) => findUser(args)),
      findFirst: vi.fn(async (args) => findUser(args)),
      findUniqueOrThrow: vi.fn(async (args) => {
        const user = findUser(args);
        if (!user) {
          throw new Error("not found");
        }
        return user;
      }),
    },
  },
}));

import {
  SOCIAL_SESSION_PATHS,
  assertSocialSessionAllowed,
  validateSocialUserInfo,
} from "../superadmin-social";

const SUPERADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const ADMIN = "aaaaaaaa-0000-4000-8000-000000000002";
const USER = "aaaaaaaa-0000-4000-8000-000000000003";

const REFUSAL = {
  status: "FORBIDDEN",
  statusCode: 403,
  body: {
    code: "SOCIAL_SIGN_IN_NOT_ALLOWED",
    message: "This account cannot sign in with a social provider",
  },
};

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

const endpointContext = {
  context: {
    internalAdapter: {
      findUserById: async (id: string) => users.get(id) ?? null,
    },
  },
} as unknown as GenericEndpointContext;

function linkAccountData(userId: string | undefined, email: string) {
  return {
    user: { id: userId, email, name: "Someone", emailVerified: true },
    source: {
      action: "link-account" as const,
      method: "oauth" as const,
      oauth: { providerId: "stub" },
    },
  };
}

beforeEach(() => {
  users.clear();
  users.set(SUPERADMIN, {
    id: SUPERADMIN,
    email: "serwis@example.com",
    role: "superadmin",
  });
  users.set(ADMIN, { id: ADMIN, email: "admin@example.com", role: "admin" });
  users.set(USER, { id: USER, email: "user@example.com", role: "user" });
});

describe("SOCIAL_SESSION_PATHS", () => {
  it("lists the social callback and the social sign-in", () => {
    expect([...SOCIAL_SESSION_PATHS]).toEqual([
      "/callback/:id",
      "/sign-in/social",
    ]);
  });
});

describe("assertSocialSessionAllowed with the default switch", () => {
  it.each([
    "/callback/:id",
    "/callback/stub",
    "/callback/google",
    "/sign-in/social",
  ])(
    "refuses a superadmin session on %s with 403 SOCIAL_SIGN_IN_NOT_ALLOWED",
    async (path) => {
      const error = await rejection(
        assertSocialSessionAllowed({
          path,
          userId: SUPERADMIN,
          allowSuperadmin: false,
        }),
      );

      expect(error).toMatchObject(REFUSAL);
    },
  );

  it.each([
    "/sign-in/email",
    "/admin/impersonate-user",
    "/reset-password",
    "/callback",
    undefined,
  ])("lets a superadmin session through on %s", async (path) => {
    expect(
      await rejection(
        assertSocialSessionAllowed({
          path,
          userId: SUPERADMIN,
          allowSuperadmin: false,
        }),
      ),
    ).toBeNull();
  });

  it.each([
    ["an admin", ADMIN],
    ["a user", USER],
  ])("lets %s through on the social callback", async (_label, userId) => {
    expect(
      await rejection(
        assertSocialSessionAllowed({
          path: "/callback/:id",
          userId,
          allowSuperadmin: false,
        }),
      ),
    ).toBeNull();
    expect(
      await rejection(
        assertSocialSessionAllowed({
          path: "/sign-in/social",
          userId,
          allowSuperadmin: false,
        }),
      ),
    ).toBeNull();
  });
});

describe("assertSocialSessionAllowed with socialSignInForSuperadmin: true", () => {
  it.each(["/callback/:id", "/callback/stub", "/sign-in/social"])(
    "lets a superadmin session through on %s",
    async (path) => {
      expect(
        await rejection(
          assertSocialSessionAllowed({
            path,
            userId: SUPERADMIN,
            allowSuperadmin: true,
          }),
        ),
      ).toBeNull();
    },
  );
});

describe("validateSocialUserInfo", () => {
  it("refuses linking a provider to a superadmin with SOCIAL_SIGN_IN_NOT_ALLOWED", async () => {
    const validate = validateSocialUserInfo(false);

    const result = await validate?.(
      linkAccountData(SUPERADMIN, "serwis@example.com"),
      endpointContext,
    );

    expect(result).toMatchObject({ error: "SOCIAL_SIGN_IN_NOT_ALLOWED" });
  });

  it.each([
    ["an admin", ADMIN, "admin@example.com"],
    ["a user", USER, "user@example.com"],
  ])("lets %s link a provider", async (_label, userId, email) => {
    const validate = validateSocialUserInfo(false);

    expect(
      await validate?.(linkAccountData(userId, email), endpointContext),
    ).toBeUndefined();
  });

  it("refuses linking a provider to a user id it cannot find", async () => {
    const validate = validateSocialUserInfo(false);

    const result = await validate?.(
      linkAccountData(
        "aaaaaaaa-0000-4000-8000-0000000000ff",
        "ghost@example.com",
      ),
      endpointContext,
    );

    expect(result).toMatchObject({ error: "SOCIAL_SIGN_IN_NOT_ALLOWED" });
  });

  it("lets a superadmin link a provider when the switch is on", async () => {
    const validate = validateSocialUserInfo(true);

    expect(
      await validate?.(
        linkAccountData(SUPERADMIN, "serwis@example.com"),
        endpointContext,
      ),
    ).toBeUndefined();
  });

  it("lets a new user be created, whatever the method", async () => {
    const validate = validateSocialUserInfo(false);

    expect(
      await validate?.(
        {
          user: { email: "new@example.com", name: "New" },
          source: { action: "create-user", method: "email-password" },
        },
        endpointContext,
      ),
    ).toBeUndefined();
    expect(
      await validate?.(
        {
          user: { email: "new@example.com", name: "New" },
          source: {
            action: "create-user",
            method: "oauth",
            oauth: { providerId: "stub" },
          },
        },
        endpointContext,
      ),
    ).toBeUndefined();
  });
});
