// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockRedirect } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=anna" })),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/lib/prisma", async () => ({
  prisma: (await import("./request-principal-fixture")).database.prisma,
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("./member-role-fixture")).F,
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: (await import("./member-role-fixture")).F,
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { F } = await import("./member-role-fixture");
  const { principalModules } = await import("./request-principal-fixture");
  return { modules: applyGatoConfig(principalModules, F) };
});

import { getSwitchableOrganizationsQuery } from "@/features/organizations/services/queries/switchable-organizations-query";
import { withRequest } from "@/test/request-scope";
import {
  getCurrentUser,
  getCurrentUserWithImpersonation,
  getImpersonatedByUserId,
  requireUser,
} from "../helpers";
import { ModuleAccessDeniedError } from "../module-access-denied-error";
import { readAuthoritativeSession } from "../request-auth";
import { runWithRequestPrincipal } from "../request-principal";
import {
  annaSession,
  basiaInA,
  seedDatabase,
} from "./request-principal-fixture";

function underPrincipal<T>(read: () => Promise<T>): Promise<T> {
  return runWithRequestPrincipal(basiaInA(), read);
}

beforeEach(() => {
  seedDatabase();
  const session = annaSession();
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue({
    ...session,
    session: { ...session.session, impersonatedBy: "user-boss" },
  });
  mockRedirect.mockClear();
});

describe("a session cookie next to a request principal", () => {
  it("gives no session", async () => {
    await expect(underPrincipal(readAuthoritativeSession)).resolves.toBeNull();
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("gives no session either when the same request read it before", async () => {
    const seen = await withRequest(async () => {
      const before = await readAuthoritativeSession();
      const under = await underPrincipal(readAuthoritativeSession);
      const after = await readAuthoritativeSession();
      return [before?.user.id, under, after?.user.id];
    });

    expect(seen).toEqual(["user-anna", null, "user-anna"]);
  });

  it("gives no current user", async () => {
    await expect(underPrincipal(getCurrentUser)).resolves.toBeNull();
  });

  it("refuses requireUser without a redirect", async () => {
    const refusal = await underPrincipal(requireUser).catch(
      (error: unknown) => error,
    );

    expect(refusal).toBeInstanceOf(ModuleAccessDeniedError);
    expect(refusal).toHaveProperty("moduleKey", "account");
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("gives no impersonator", async () => {
    await expect(underPrincipal(getImpersonatedByUserId)).resolves.toBeNull();
    await expect(
      underPrincipal(getCurrentUserWithImpersonation),
    ).resolves.toStrictEqual({
      user: null,
      impersonatedBy: null,
      expiresAt: null,
      impersonationReason: null,
    });
  });

  it("lists none of the organizations of the session's user", async () => {
    await expect(
      underPrincipal(getSwitchableOrganizationsQuery),
    ).resolves.toEqual([]);
  });
});
