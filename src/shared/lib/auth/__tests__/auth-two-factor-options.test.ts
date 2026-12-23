import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";
import type { SendCoreMail } from "../email-verification";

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
  authPlugins: [{ id: "module-probe" }],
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

type PluginWithOptions = BetterAuthPlugin & {
  options?: Record<string, unknown>;
};

const send: SendCoreMail = async () => undefined;

const SETTINGS: AuthSettings = {
  passwordMinLength: 8,
  passwordEnabled: true,
  sessionExpiresInSeconds: 604800,
  sessionUpdateAgeSeconds: 86400,
  emailVerification: "off",
  socialProviders: [],
  socialSignInForSuperadmin: false,
  magicLink: null,
  organizationMemberLimit: 10000,
  twoFactorEnabled: false,
};

async function optionsFor(
  gatoConfig: Record<string, unknown>,
): Promise<BetterAuthOptions> {
  config.current = gatoConfig;
  vi.resetModules();
  const { auth } = await import("../index");
  return auth.options as BetterAuthOptions;
}

function twoFactorOf(options: BetterAuthOptions): PluginWithOptions[] {
  return ((options.plugins ?? []) as PluginWithOptions[]).filter(
    (plugin) => plugin.id === "two-factor",
  );
}

beforeEach(() => {
  config.current = {};
});

describe("the two-factor plugin in the auth instance", () => {
  it.each([
    ["without an auth block", {}],
    ["without auth.twoFactor", { auth: {} }],
    ["with auth.twoFactor false", { auth: { twoFactor: false } }],
  ])("is absent %s", async (_case, gatoConfig) => {
    expect(twoFactorOf(await optionsFor(gatoConfig))).toEqual([]);
  });

  it("is present once with auth.twoFactor true", async () => {
    expect(
      twoFactorOf(await optionsFor({ auth: { twoFactor: true } })),
    ).toHaveLength(1);
  });

  it("names the project, asks for a first code and sets nothing else", async () => {
    const [plugin] = twoFactorOf(
      await optionsFor({ auth: { twoFactor: true } }),
    );

    expect(plugin?.options).toEqual({
      issuer: "Acme",
      skipVerificationOnEnable: false,
    });
  });

  it("runs before the plugins of modules", async () => {
    const { plugins = [] } = await optionsFor({ auth: { twoFactor: true } });
    const ids = plugins.map((plugin) => plugin.id);

    expect(
      ids.filter((id) => id === "two-factor" || id === "module-probe"),
    ).toEqual(["two-factor", "module-probe"]);
  });

  it("closes the three unused endpoints with the setting on", async () => {
    expect(
      (await optionsFor({ auth: { twoFactor: true } })).disabledPaths,
    ).toEqual([
      "/two-factor/get-totp-uri",
      "/two-factor/send-otp",
      "/two-factor/verify-otp",
    ]);
  });

  it.each([
    ["without an auth block", {}],
    ["with auth.twoFactor false", { auth: { twoFactor: false } }],
  ])("closes no endpoint %s", async (_case, gatoConfig) => {
    expect((await optionsFor(gatoConfig)).disabledPaths ?? []).toEqual([]);
  });
});

describe("two-factor module", () => {
  it("lists the closed paths", async () => {
    const { CLOSED_TWO_FACTOR_PATHS } = await import("../two-factor");

    expect(CLOSED_TWO_FACTOR_PATHS).toEqual([
      "/two-factor/get-totp-uri",
      "/two-factor/send-otp",
      "/two-factor/verify-otp",
    ]);
  });

  it("twoFactorPlugins returns no plugin when the setting is off", async () => {
    const { twoFactorPlugins } = await import("../two-factor");

    expect(
      twoFactorPlugins({ settings: SETTINGS, issuer: "Acme", send }),
    ).toEqual([]);
  });

  it("twoFactorPlugins returns the plugin with the given issuer and the code rules when the setting is on", async () => {
    const { twoFactorPlugins } = await import("../two-factor");
    const plugins = twoFactorPlugins({
      settings: { ...SETTINGS, twoFactorEnabled: true },
      issuer: "Other Name",
      send,
    }) as PluginWithOptions[];

    expect(
      plugins
        .filter(({ id }) => id === "two-factor")
        .map(({ options }) => options),
    ).toEqual([{ issuer: "Other Name", skipVerificationOnEnable: false }]);
    expect(
      plugins.filter(({ id }) => id === "gato-two-factor-rules"),
    ).toHaveLength(1);
  });
});
