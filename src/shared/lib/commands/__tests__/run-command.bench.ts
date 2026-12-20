import { bench, describe, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OperationResult } from "@/shared/types/common";

const { mockGetOrgContext } = vi.hoisted(() => ({
  mockGetOrgContext: vi.fn(),
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next-intl/server", () => ({
  getLocale: async () => "en",
  getTranslations: async () =>
    Object.assign((key: string) => key, { has: () => false }),
}));
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: vi.fn(async () => null),
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(),
  checkModuleAccess: vi.fn(),
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/modules.client.generated", () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: [
    { key: "acme", nav: [], routePrefixes: [], commands: ["acme.rename"] },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

const { defineCommand } = await import("../define-command");
const { runCommand } = await import("../run-command");
const { removeDevtoolsSink } = await import("@/shared/lib/devtools/probe");

const context: OrgContext = {
  userId: "user-1",
  organizationId: "org-a",
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "UTC",
  impersonatedBy: null,
};

const command = defineCommand({
  key: "acme.rename",
  module: "acme",
  access: "member",
  input: z.object({ id: z.string(), name: z.string() }),
  failureMessage: "Rename failed",
  run: async () => ({ success: true }) as OperationResult<unknown>,
});

mockGetOrgContext.mockImplementation(async () => context);
removeDevtoolsSink();

describe("runCommand without a sink", () => {
  bench("a successful command", async () => {
    await runCommand(command, { id: "1", name: "Old" }, undefined);
  });
});
