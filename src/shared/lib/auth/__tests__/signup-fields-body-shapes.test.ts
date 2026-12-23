import { afterEach, describe, expect, it, vi } from "vitest";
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

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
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
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {}, authPrisma: {} }));

const REQUIRED_TEXT: SignupFieldDefinition = {
  id: "fixture.company",
  kind: "text",
  label: "fixture.company-label",
  required: true,
};

type BeforeHook = (input: Record<string, unknown>) => Promise<unknown>;

async function emailSignupHookWith(
  definitions: typeof registry.definitions,
  body: unknown,
): Promise<unknown> {
  registry.definitions = definitions;
  vi.resetModules();
  const { auth } = await import("../index");
  const before = (auth.options.hooks as { before: BeforeHook }).before;
  return before({ path: "/sign-up/email", body });
}

afterEach(() => {
  registry.definitions = [];
});

const BODIES_WITHOUT_FIELDS: [string, unknown][] = [
  ["undefined", undefined],
  ["null", null],
  ["a string", "plain text"],
];

describe("email sign-up hook with a body that carries no sign-up fields object", () => {
  it.each(BODIES_WITHOUT_FIELDS)(
    "a %s body passes with no sign-up field values when no module declares a field",
    async (_label, body) => {
      const result = await emailSignupHookWith([], body);

      expect(result).toEqual({ context: { signupFields: new Map() } });
    },
  );

  it.each(BODIES_WITHOUT_FIELDS)(
    "a %s body is refused with SIGNUP_FIELD_INVALID for the missing required field",
    async (_label, body) => {
      await expect(
        emailSignupHookWith(
          [{ module: "fixture", value: [REQUIRED_TEXT] }],
          body,
        ),
      ).rejects.toMatchObject({
        name: "APIError",
        body: {
          code: "SIGNUP_FIELD_INVALID",
          fieldId: "fixture.company",
        },
      });
    },
  );
});
