// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createIntlMock } from "./intl-fixture";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockLogger,
  intl,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  intl: {
    locale: "en" as "en" | "pl",
    failTranslations: false,
    translationCalls: 0,
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("next-intl/server", () => createIntlMock(intl));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: vi.fn(async () => null),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: { findUnique: mockOrganizationFindUnique },
  },
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("@/shared/lib/auth/__tests__/member-role-fixture")).F,
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: (await import("@/shared/lib/auth/__tests__/member-role-fixture"))
    .F,
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { F, fixtureModules } =
    await import("@/shared/lib/auth/__tests__/member-role-fixture");
  return { modules: applyGatoConfig(fixtureModules, F) };
});
vi.mock("@/modules.client.generated", async () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: (await import("@/modules.data.generated")).modules,
}));

import { defineCommand } from "../define-command";
import { runCommand } from "../run-command";

const ID = "11111111-1111-4111-8111-111111111111";

const runSpy = vi.fn(async () => ({ success: true as const }));

const removeAnyUpload = defineCommand({
  key: "uploads.remove-any",
  module: "uploads",
  access: "member",
  input: z.object({ id: z.uuid() }),
  permission: "uploads.delete-others",
  deniedCode: "core.denied",
  failureMessage: "Could not remove the file",
  run: () => runSpy(),
});

function signedInMember(role: string): void {
  mockGetSession.mockResolvedValue({
    user: { id: "u1", role: "user" },
    session: { activeOrganizationId: "org-1" },
  });
  mockMemberFindFirst.mockResolvedValue({
    role,
    organization: { timezone: null },
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockMemberFindFirst.mockReset();
  mockOrganizationFindUnique.mockReset();
  mockOrganizationFindUnique.mockResolvedValue({ timezone: null });
  runSpy.mockClear();
  intl.locale = "en";
});

describe("runCommand with a permission granted by a custom role", () => {
  it("runs uploads.delete-others for an accountant", async () => {
    signedInMember("accountant");

    const result = await runCommand(removeAnyUpload, { id: ID }, undefined);

    expect(result).toEqual({ success: true });
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it("denies a plain member with core.denied and never runs", async () => {
    signedInMember("member");

    const result = await runCommand(removeAnyUpload, { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("denies an undeclared stored role with core.denied", async () => {
    signedInMember("gone");

    const result = await runCommand(removeAnyUpload, { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("denies an office-admin, whose base admin lost the permission to the override", async () => {
    signedInMember("office-admin");

    const result = await runCommand(removeAnyUpload, { id: ID }, undefined);

    expect(result).toMatchObject({ success: false, code: "core.denied" });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("checks the service-mode confirmation before the permission", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "sa-1", role: "superadmin" },
      session: { activeOrganizationId: "org-2" },
    });
    mockMemberFindFirst.mockResolvedValue(null);
    mockOrganizationFindUnique.mockResolvedValue({ timezone: null });

    const result = await runCommand(removeAnyUpload, { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("checks the service-mode confirmation for an accountant on a stale confirmation of another organization", async () => {
    signedInMember("accountant");

    const result = await runCommand(
      removeAnyUpload,
      { id: ID },
      { serviceModeConfirmed: true, organizationId: "org-other" },
    );

    expect(result).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });
});
