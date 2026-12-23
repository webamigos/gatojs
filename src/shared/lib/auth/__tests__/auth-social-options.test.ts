import type { BetterAuthOptions } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

const CREDENTIALS: Record<string, string> = {
  AUTH_GOOGLE_CLIENT_ID: "id-g",
  AUTH_GOOGLE_CLIENT_SECRET: "secret-g",
  AUTH_GITHUB_CLIENT_ID: "id-h",
  AUTH_GITHUB_CLIENT_SECRET: "secret-h",
};

function setCredentials(names: readonly string[]): void {
  for (const name of names) {
    const value = CREDENTIALS[name] ?? "";
    vi.stubEnv(name, value);
    mockEnv[name] = value;
  }
}

async function optionsFor(
  gatoConfig: Record<string, unknown>,
): Promise<BetterAuthOptions> {
  config.current = gatoConfig;
  vi.resetModules();
  const { auth } = await import("../index");
  return auth.options as BetterAuthOptions;
}

function providers(options: BetterAuthOptions) {
  return (options.socialProviders ?? {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
}

beforeEach(() => {
  config.current = {};
  for (const name of Object.keys(CREDENTIALS)) {
    vi.stubEnv(name, "");
    delete mockEnv[name];
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  mockEnv.APP_URL = "http://localhost:3000";
});

describe("better-auth account options", () => {
  it("pins token encryption and the linking policy", async () => {
    const options = await optionsFor({});

    expect(options.account).toEqual({
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        trustedProviders: [],
        requireLocalEmailVerified: true,
        allowDifferentEmails: false,
        updateUserInfoOnLink: false,
        allowUnlinkingAll: false,
      },
    });
  });
});

describe("better-auth error page", () => {
  it("sends callback errors to the app's own sign-in page", async () => {
    const options = await optionsFor({});

    expect(options.onAPIError?.errorURL).toBe("http://localhost:3000/sign-in");
  });

  it("builds the error page address without a double slash when APP_URL ends with a slash", async () => {
    mockEnv.APP_URL = "http://localhost:3000/";

    const options = await optionsFor({});

    expect(options.onAPIError?.errorURL).toBe("http://localhost:3000/sign-in");
  });
});

describe("better-auth callback URL origin check", () => {
  it("keeps the origin check on explicitly, so the test environment default cannot turn it off", async () => {
    const options = await optionsFor({});

    expect(options.advanced?.disableOriginCheck).toBe(false);
  });
});

describe("better-auth user validation", () => {
  it("installs a validateUserInfo gate", async () => {
    const options = await optionsFor({});

    expect(typeof options.user?.validateUserInfo).toBe("function");
  });
});

describe("better-auth social providers from the config and env", () => {
  it("configures no provider when the config lists none, even with keys in env", async () => {
    setCredentials(Object.keys(CREDENTIALS));

    const options = await optionsFor({});

    expect(Object.keys(providers(options))).toEqual([]);
  });

  it("configures every listed provider with both keys, in config order", async () => {
    setCredentials(Object.keys(CREDENTIALS));

    const options = await optionsFor({
      auth: {
        socialProviders: [
          { id: "github" },
          { id: "google", hostedDomain: "example.com" },
        ],
      },
    });

    expect(Object.keys(providers(options))).toEqual(["github", "google"]);
    expect(providers(options).github).toMatchObject({
      clientId: "id-h",
      clientSecret: "secret-h",
    });
    expect(providers(options).google).toMatchObject({
      clientId: "id-g",
      clientSecret: "secret-g",
      hd: "example.com",
      prompt: "select_account",
    });
  });

  it("leaves out a listed provider whose keys are not set", async () => {
    setCredentials(["AUTH_GITHUB_CLIENT_ID", "AUTH_GITHUB_CLIENT_SECRET"]);

    const options = await optionsFor({
      auth: { socialProviders: [{ id: "google" }, { id: "github" }] },
    });

    expect(Object.keys(providers(options))).toEqual(["github"]);
  });

  it("leaves out a listed provider with only its client id", async () => {
    setCredentials(["AUTH_GOOGLE_CLIENT_ID"]);

    const options = await optionsFor({
      auth: { socialProviders: [{ id: "google" }] },
    });

    expect(Object.keys(providers(options))).toEqual([]);
  });

  it("requires a verified email on the providers when auth.emailVerification is required", async () => {
    setCredentials(Object.keys(CREDENTIALS));

    const options = await optionsFor({
      auth: {
        emailVerification: "required",
        socialProviders: [{ id: "google" }, { id: "github" }],
      },
    });

    expect(providers(options).google?.requireEmailVerification).toBe(true);
    expect(providers(options).github?.requireEmailVerification).toBe(true);
  });

  it("does not require a verified email on the providers by default", async () => {
    setCredentials(Object.keys(CREDENTIALS));

    const options = await optionsFor({
      auth: { socialProviders: [{ id: "google" }, { id: "github" }] },
    });

    expect(providers(options).google?.requireEmailVerification).toBe(false);
    expect(providers(options).github?.requireEmailVerification).toBe(false);
  });

  it("keeps implicit social sign-up on until a required sign-up field exists", async () => {
    setCredentials(Object.keys(CREDENTIALS));

    const options = await optionsFor({
      auth: { socialProviders: [{ id: "google" }] },
    });

    expect(providers(options).google?.disableImplicitSignUp).toBe(false);
  });

  it("reads provider keys set only in the process environment", async () => {
    vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "id-g");
    vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "secret-g");

    const options = await optionsFor({
      auth: { socialProviders: [{ id: "google" }] },
    });

    expect(providers(options).google?.clientId).toBe("id-g");
    expect(providers(options).google?.clientSecret).toBe("secret-g");
  });
});
