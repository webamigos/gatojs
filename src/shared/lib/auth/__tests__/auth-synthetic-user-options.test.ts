import type { BetterAuthOptions } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockEnv, config } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  } as Record<string, unknown>,
  config: { current: {} as Record<string, unknown> },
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

const GIVEN = {
  coreFields: {
    name: "Ada",
    email: "ada@example.com",
    emailVerified: false,
    image: null,
    createdAt: new Date("2026-03-04T05:06:07.089Z"),
    updatedAt: new Date("2026-03-04T05:06:07.089Z"),
  },
  additionalFields: { locale: "pl" },
  id: "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b",
};

async function syntheticUserFor(
  gatoConfig: Record<string, unknown>,
  profile: { name?: string; image?: string } = {},
): Promise<Record<string, unknown> | undefined> {
  config.current = gatoConfig;
  vi.resetModules();
  const { auth } = await import("../index");
  const options = auth.options as BetterAuthOptions;
  return options.emailAndPassword?.customSyntheticUser?.({
    ...GIVEN,
    coreFields: { ...GIVEN.coreFields, ...profile },
  });
}

beforeEach(() => {
  config.current = {};
});

describe("the synthetic user of the auth instance", () => {
  it.each([
    ["without an auth block", {}],
    ["with auth.twoFactor false", { auth: { twoFactor: false } }],
  ])("has the defaults of a new user %s", async (_case, gatoConfig) => {
    expect(await syntheticUserFor(gatoConfig)).toStrictEqual({
      name: "Ada",
      email: "ada@example.com",
      emailVerified: false,
      image: null,
      createdAt: new Date("2026-03-04T05:06:07.089Z"),
      updatedAt: new Date("2026-03-04T05:06:07.089Z"),
      locale: "pl",
      role: "user",
      banned: false,
      banReason: null,
      banExpires: null,
      id: "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b",
    });
  });

  it("also has twoFactorEnabled false with auth.twoFactor true", async () => {
    expect(await syntheticUserFor({ auth: { twoFactor: true } })).toStrictEqual(
      {
        name: "Ada",
        email: "ada@example.com",
        emailVerified: false,
        image: null,
        createdAt: new Date("2026-03-04T05:06:07.089Z"),
        updatedAt: new Date("2026-03-04T05:06:07.089Z"),
        locale: "pl",
        role: "user",
        banned: false,
        banReason: null,
        banExpires: null,
        twoFactorEnabled: false,
        id: "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b",
      },
    );
  });

  it("has the name without outer spaces and keeps the image", async () => {
    expect(
      await syntheticUserFor(
        {},
        { name: "  Ada  Lovelace ", image: "https://example.com/ada.png" },
      ),
    ).toMatchObject({
      name: "Ada  Lovelace",
      email: "ada@example.com",
      image: "https://example.com/ada.png",
    });
  });

  it.each([
    [
      "a blank name",
      { name: "   " },
      {
        code: "INVALID_NAME",
        message:
          "The name must be 1 to 100 characters long and must not contain control characters.",
      },
    ],
    [
      "an http:// image",
      { image: "http://example.com/ada.png" },
      {
        code: "INVALID_IMAGE",
        message:
          "The image must be an https:// address of at most 2048 characters.",
      },
    ],
  ])("is refused with %s", async (_label, profile, body) => {
    await expect(syntheticUserFor({}, profile)).rejects.toMatchObject({
      statusCode: 400,
      body,
    });
  });
});
