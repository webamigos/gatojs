import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  env: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
  },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {}, authPrisma: {} }));

import { auth } from "../index";

interface OrganizationPluginShape {
  schema?: { organization?: { fields?: Record<string, unknown> } };
  options?: {
    schema?: {
      organization?: { additionalFields?: Record<string, unknown> };
    };
  };
}

function organizationPlugin(): OrganizationPluginShape {
  const plugin = auth.options.plugins.find(
    (candidate) => candidate.id === "organization",
  );
  expect(plugin).toBeDefined();
  return plugin as unknown as OrganizationPluginShape;
}

describe("better-auth organization plugin: timezone field", () => {
  it("the organization table schema has timezone as an optional string clients cannot set", () => {
    expect(organizationPlugin().schema?.organization?.fields?.timezone).toEqual(
      { type: "string", required: false, input: false },
    );
  });

  it("the plugin options declare timezone as the only additional organization field", () => {
    expect(
      organizationPlugin().options?.schema?.organization?.additionalFields,
    ).toEqual({
      timezone: { type: "string", required: false, input: false },
    });
  });
});
