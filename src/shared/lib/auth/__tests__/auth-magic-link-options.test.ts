import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

type MagicLinkPlugin = BetterAuthPlugin & {
  options?: Record<string, unknown>;
  rateLimit?: { window: number; max: number }[];
};

async function pluginsFor(
  gatoConfig: Record<string, unknown>,
): Promise<MagicLinkPlugin[]> {
  config.current = gatoConfig;
  vi.resetModules();
  const { auth } = await import("../index");
  return ((auth.options as BetterAuthOptions).plugins ??
    []) as MagicLinkPlugin[];
}

function magicLinkOf(plugins: MagicLinkPlugin[]): MagicLinkPlugin[] {
  return plugins.filter((plugin) => plugin.id === "magic-link");
}

beforeEach(() => {
  config.current = {};
});

describe("the magic link plugin in the auth instance", () => {
  it("is absent without auth.magicLink", async () => {
    expect(magicLinkOf(await pluginsFor({}))).toEqual([]);
  });

  it("is absent with auth.magicLink false", async () => {
    expect(
      magicLinkOf(await pluginsFor({ auth: { magicLink: false } })),
    ).toEqual([]);
  });

  it("is present once with auth.magicLink true", async () => {
    expect(
      magicLinkOf(await pluginsFor({ auth: { magicLink: true } })),
    ).toHaveLength(1);
  });

  it("keeps tokens hashed, lets the gate decide sign-up and expires after 15 minutes", async () => {
    const [plugin] = magicLinkOf(
      await pluginsFor({ auth: { magicLink: true } }),
    );

    expect(plugin?.options).toMatchObject({
      expiresIn: 900,
      storeToken: "hashed",
      disableSignUp: false,
      rateLimit: { window: 60, max: 5 },
    });
  });

  it("expires after the configured minutes", async () => {
    const [plugin] = magicLinkOf(
      await pluginsFor({ auth: { magicLink: { expiresInMinutes: 30 } } }),
    );

    expect(plugin?.options).toMatchObject({ expiresIn: 1800 });
  });

  it("limits both endpoints to 5 calls per 60 seconds", async () => {
    const [plugin] = magicLinkOf(
      await pluginsFor({ auth: { magicLink: true } }),
    );

    expect(
      plugin?.rateLimit?.map(({ window, max }) => ({ window, max })),
    ).toEqual([{ window: 60, max: 5 }]);
  });

  it("sits before the profile rules plugin", async () => {
    const ids = (await pluginsFor({ auth: { magicLink: true } })).map(
      (plugin) => plugin.id,
    );

    expect(ids.indexOf("magic-link")).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf("magic-link")).toBeLessThan(
      ids.indexOf("gato-profile-rules"),
    );
  });
});

describe("magicLinkPlugins", () => {
  it("returns no plugin when magic link is off", async () => {
    const { magicLinkPlugins } = await import("../magic-link");

    expect(
      magicLinkPlugins({
        settings: {
          passwordMinLength: 8,
          passwordEnabled: true,
          sessionExpiresInSeconds: 604800,
          sessionUpdateAgeSeconds: 86400,
          organizationMemberLimit: 10000,
          emailVerification: "off",
          socialProviders: [],
          socialSignInForSuperadmin: false,
          magicLink: null,
          twoFactorEnabled: false,
        },
        send: async () => undefined,
      }),
    ).toEqual([]);
  });
});
