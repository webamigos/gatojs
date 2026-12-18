// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv } = vi.hoisted(() => ({
  mockPrisma: {
    invitation: { findFirst: vi.fn(), update: vi.fn() },
    organization: { findFirst: vi.fn(), create: vi.fn() },
    member: { create: vi.fn(), findFirst: vi.fn() },
    user: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    account: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: false,
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  authPlugins: [{ id: "test-module-plugin" }],
}));

import { auth } from "../index";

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
  mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });
  mockPrisma.user.findFirst.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue(null);
});

describe("profileRulesPlugin in the core auth instance", () => {
  it("is registered next to the module plugins", () => {
    const ids = (auth.options.plugins ?? []).map((plugin): string => plugin.id);

    expect(ids).toContain("gato-profile-rules");
    expect(ids).toContain("test-module-plugin");
  });

  it("is registered exactly once", () => {
    const ids = (auth.options.plugins ?? []).map((plugin): string => plugin.id);

    expect(ids.filter((id) => id === "gato-profile-rules")).toEqual([
      "gato-profile-rules",
    ]);
  });

  it("refuses a 101-character sign-up name with 400 INVALID_NAME", async () => {
    const error = await rejection(
      auth.api.signUpEmail({
        body: {
          name: "c".repeat(101),
          email: "jan@example.com",
          password: "password123",
        },
      }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_NAME" },
    });
  });

  it("refuses a 101-character name when the auth database layer creates a user", async () => {
    const context = await auth.$context;

    const error = await rejection(
      context.internalAdapter.createUser(
        {
          name: "c".repeat(101),
          email: "created@example.com",
          emailVerified: true,
        },
        { method: "admin" },
      ),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_NAME" },
    });
  });

  it("refuses a name with a control character when the auth database layer creates a user", async () => {
    const context = await auth.$context;

    const error = await rejection(
      context.internalAdapter.createUser(
        {
          name: "Jan\u0007",
          email: "created@example.com",
          emailVerified: true,
        },
        { method: "admin" },
      ),
    );

    expect(error).toMatchObject({ body: { code: "INVALID_NAME" } });
  });

  it("refuses a 101-character name when the auth database layer updates a user", async () => {
    const context = await auth.$context;

    const error = await rejection(
      context.internalAdapter.updateUser("u-1", { name: "c".repeat(101) }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_NAME" },
    });
  });

  it("refuses a javascript image when the auth database layer updates a user", async () => {
    const context = await auth.$context;

    const error = await rejection(
      context.internalAdapter.updateUser("u-1", {
        image: "javascript:alert(1)",
      }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_IMAGE" },
    });
  });
});
