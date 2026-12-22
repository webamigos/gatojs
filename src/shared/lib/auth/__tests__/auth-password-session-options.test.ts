import type { BetterAuthOptions } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockEnv, config } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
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
}));
vi.mock("@/gato.config", () => ({
  get default() {
    return config.current;
  },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {}, authPrisma: {} }));

async function optionsFor(
  gatoConfig: Record<string, unknown>,
): Promise<BetterAuthOptions> {
  config.current = gatoConfig;
  vi.resetModules();
  const { auth } = await import("../index");
  return auth.options as BetterAuthOptions;
}

beforeEach(() => {
  config.current = {};
});

describe("better-auth password options", () => {
  it("passes the default minimum of 8 and the maximum of 128", async () => {
    const options = await optionsFor({});

    expect(options.emailAndPassword?.minPasswordLength).toBe(8);
    expect(options.emailAndPassword?.maxPasswordLength).toBe(128);
  });

  it("passes the configured minimum of 12", async () => {
    const options = await optionsFor({ auth: { password: { minLength: 12 } } });

    expect(options.emailAndPassword?.minPasswordLength).toBe(12);
    expect(options.emailAndPassword?.maxPasswordLength).toBe(128);
  });

  it("passes a configured minimum of 128", async () => {
    const options = await optionsFor({
      auth: { password: { minLength: 128 } },
    });

    expect(options.emailAndPassword?.minPasswordLength).toBe(128);
    expect(options.emailAndPassword?.maxPasswordLength).toBe(128);
  });

  it("keeps revoking sessions on password reset whatever the settings", async () => {
    expect(
      (await optionsFor({})).emailAndPassword?.revokeSessionsOnPasswordReset,
    ).toBe(true);
    expect(
      (await optionsFor({ auth: { password: { minLength: 12 } } }))
        .emailAndPassword?.revokeSessionsOnPasswordReset,
    ).toBe(true);
  });
});

describe("better-auth session options", () => {
  it("defaults to 7 days of lifetime and a refresh after 24 hours", async () => {
    const options = await optionsFor({});

    expect(options.session?.expiresIn).toBe(604800);
    expect(options.session?.updateAge).toBe(86400);
  });

  it("maps expiresInDays to expiresIn and refreshAfterHours to updateAge", async () => {
    const options = await optionsFor({
      auth: { session: { expiresInDays: 14, refreshAfterHours: 6 } },
    });

    expect(options.session?.expiresIn).toBe(1209600);
    expect(options.session?.updateAge).toBe(21600);
  });

  it("keeps the 5-minute cookie cache and the impersonation reason field", async () => {
    const options = await optionsFor({
      auth: { session: { expiresInDays: 14 } },
    });

    expect(options.session?.cookieCache).toEqual({
      enabled: true,
      maxAge: 300,
    });
    expect(options.session?.additionalFields).toHaveProperty(
      "impersonationReason",
    );
  });
});
