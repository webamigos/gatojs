// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { startupCheckInput } from "@/shared/lib/env-check/startup-check-input";

const { moduleSchema, transport, field } = vi.hoisted(() => ({
  moduleSchema: { marker: "module schema" },
  transport: { id: "ses", module: "mail-ses", enabled: true },
  field: {
    id: "fixture.company",
    kind: "text",
    label: "fixture.company-label",
    required: true,
  },
}));

const registry = vi.hoisted(() => ({ fieldRequired: true }));

vi.mock("@/server-registry.generated", () => ({
  moduleEnvSchemas: [moduleSchema],
  gatoConfig: {
    auth: {
      emailVerification: "required",
      socialProviders: [{ id: "google" }, { id: "github" }],
    },
  },
  mailTransportDescriptors: [transport],
  authPlugins: [{ id: "two-factor" }, { id: "passkey" }],
  get signupFieldDefinitions() {
    return [
      {
        module: "fixture",
        value: [{ ...field, required: registry.fieldRequired }],
      },
    ];
  },
}));

const source = { TARGET_ENV: "production" };
const io = { error: vi.fn(), warn: vi.fn(), exit: vi.fn() };

describe("startupCheckInput", () => {
  it("combines the given source and io with the registry", () => {
    const input = startupCheckInput(source, io);

    expect(input.source).toBe(source);
    expect(input.io).toBe(io);
    expect(input.moduleSchemas).toEqual([{ marker: "module schema" }]);
    expect(input.options).toEqual({
      mailTransports: [{ id: "ses", module: "mail-ses", enabled: true }],
      socialProviderIds: ["google", "github"],
    });
    expect(input.settings.emailVerification).toBe("required");
    expect(input.authPluginIds).toEqual(["two-factor", "passkey"]);
  });

  it.each([true, false])(
    "tells whether a sign-up field is required (%s)",
    (required) => {
      registry.fieldRequired = required;

      expect(startupCheckInput(source, io).requiredSignupField).toBe(required);
    },
  );
});
