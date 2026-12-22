import type { BetterAuthOptions } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignupFieldDefinition } from "@/shared/lib/modules/signup-fields";

const { mockEnv, registry } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  } as Record<string, unknown>,
  registry: {
    definitions: [] as {
      module: string;
      value: readonly SignupFieldDefinition[];
    }[],
  },
}));

const GATO_CONFIG = {
  auth: { socialProviders: [{ id: "google" }, { id: "github" }] },
};

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: GATO_CONFIG,
  env: mockEnv,
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  get signupFieldDefinitions() {
    return registry.definitions;
  },
  signupHandlers: [],
}));
vi.mock("@/gato.config", () => ({ default: GATO_CONFIG }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {}, authPrisma: {} }));

const CREDENTIALS: Record<string, string> = {
  AUTH_GOOGLE_CLIENT_ID: "id-g",
  AUTH_GOOGLE_CLIENT_SECRET: "secret-g",
  AUTH_GITHUB_CLIENT_ID: "id-h",
  AUTH_GITHUB_CLIENT_SECRET: "secret-h",
};

const REQUIRED_TEXT: SignupFieldDefinition = {
  id: "fixture.company",
  kind: "text",
  label: "fixture.company-label",
  required: true,
};

const OPTIONAL_CHECKBOX: SignupFieldDefinition = {
  id: "extra.newsletter",
  kind: "checkbox",
  label: "extra.newsletter-label",
  required: false,
};

async function providersFor(
  definitions: typeof registry.definitions,
): Promise<Record<string, Record<string, unknown> | undefined>> {
  registry.definitions = definitions;
  vi.resetModules();
  const { auth } = await import("../index");
  const options = auth.options as BetterAuthOptions;
  return (options.socialProviders ?? {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
}

beforeEach(() => {
  for (const [name, value] of Object.entries(CREDENTIALS)) {
    vi.stubEnv(name, value);
    mockEnv[name] = value;
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  registry.definitions = [];
});

describe("implicit social sign-up and required sign-up fields", () => {
  it("turns implicit sign-up off on every provider when an enabled module declares a required field", async () => {
    const providers = await providersFor([
      { module: "fixture", value: [REQUIRED_TEXT] },
    ]);

    expect(providers.google?.disableImplicitSignUp).toBe(true);
    expect(providers.github?.disableImplicitSignUp).toBe(true);
  });

  it("turns implicit sign-up off when the required field sits in a second module", async () => {
    const providers = await providersFor([
      { module: "extra", value: [OPTIONAL_CHECKBOX] },
      { module: "fixture", value: [REQUIRED_TEXT] },
    ]);

    expect(providers.google?.disableImplicitSignUp).toBe(true);
  });

  it("keeps implicit sign-up on when every declared field is optional", async () => {
    const providers = await providersFor([
      { module: "extra", value: [OPTIONAL_CHECKBOX] },
    ]);

    expect(providers.google?.disableImplicitSignUp).toBe(false);
    expect(providers.github?.disableImplicitSignUp).toBe(false);
  });

  it("keeps implicit sign-up on when no module declares fields (a disabled module is absent from the registry)", async () => {
    const providers = await providersFor([]);

    expect(providers.google?.disableImplicitSignUp).toBe(false);
    expect(providers.github?.disableImplicitSignUp).toBe(false);
  });
});

describe("startup check of the registered sign-up fields", () => {
  it("importing the auth module rejects a field id without its module prefix", async () => {
    registry.definitions = [
      {
        module: "crm",
        value: [{ id: "company", kind: "text", label: "c", required: true }],
      },
    ];
    vi.resetModules();

    await expect(import("../index")).rejects.toMatchObject({
      name: "SignupFieldDefinitionError",
      problems: ['crm: signup field id must start with "crm.": company'],
      message:
        'Invalid sign-up fields:\ncrm: signup field id must start with "crm.": company',
    });
  });

  it("importing the auth module succeeds for well-prefixed fields", async () => {
    registry.definitions = [{ module: "fixture", value: [REQUIRED_TEXT] }];
    vi.resetModules();

    await expect(import("../index")).resolves.toHaveProperty("auth");
  });
});
