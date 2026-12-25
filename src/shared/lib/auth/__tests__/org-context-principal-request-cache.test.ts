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

import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import { withRequest } from "@/test/request-scope";
import { getOrgContext, NoOrganizationError } from "../org-context";
import { runWithRequestPrincipal } from "../request-principal";
import {
  ANNA,
  annaSession,
  banUser,
  BASIA,
  basiaInA,
  ORG_A,
  removeMember,
  seedDatabase,
  setMemberRole,
} from "./request-principal-fixture";

beforeEach(() => {
  seedDatabase();
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue(annaSession());
});

describe("a request principal inside one React request", () => {
  it("gets the role of each run, not the memoized one", async () => {
    const principal = basiaInA();
    const roles = await withRequest(async () => {
      const first = await runWithRequestPrincipal(principal, getOrgContext);
      setMemberRole(BASIA, "member");
      const second = await runWithRequestPrincipal(principal, getOrgContext);
      return [first.orgRole, second.orgRole];
    });

    expect(roles).toEqual(["admin", "member"]);
  });

  it.each([
    ["the membership was removed", () => removeMember(BASIA)],
    ["the account was suspended", () => banUser(BASIA)],
  ])("is refused in the next run after %s", async (_case, revoke) => {
    const principal = basiaInA();
    const second = await withRequest(async () => {
      await runWithRequestPrincipal(principal, getOrgContext);
      revoke();
      return runWithRequestPrincipal(principal, getOrgContext).catch(
        (error: unknown) => error,
      );
    });

    expect(second).toBeInstanceOf(NoOrganizationError);
  });

  it("does not inherit the session context read before it, nor leave its own behind", async () => {
    const seen = await withRequest(async () => {
      const before = await getOrgContext();
      const under = await runWithRequestPrincipal(basiaInA(), () =>
        getOrgContext(),
      );
      const after = await getOrgContext();
      return [before, under, after].map(({ userId, organizationId }) => [
        userId,
        organizationId,
      ]);
    });

    expect(seen).toEqual([
      ["user-anna", "org-b"],
      ["user-basia", "org-a"],
      ["user-anna", "org-b"],
    ]);
  });

  it("leaves nothing for the session context when it comes first", async () => {
    const after = await withRequest(async () => {
      await runWithRequestPrincipal(basiaInA(), () => getOrgContext());
      return getOrgContext();
    });

    expect(after).toMatchObject({
      userId: "user-anna",
      organizationId: "org-b",
    });
  });

  it("does not move the tenant guard of the surrounding session to its organization", async () => {
    const organizationId = await withRequest(async () => {
      await getOrgContext();
      await runWithRequestPrincipal(basiaInA(), () => getOrgContext());
      return currentRequestOrganization();
    });

    expect(organizationId).toBe("org-b");
  });

  it("keeps two principals of one request apart", async () => {
    const users = await withRequest(async () => {
      const contexts = await Promise.all([
        runWithRequestPrincipal(basiaInA(), () => getOrgContext()),
        runWithRequestPrincipal(
          basiaInA({ userId: ANNA, organizationId: ORG_A }),
          () => getOrgContext(),
        ),
      ]);
      return contexts.map(({ userId, orgRole }) => [userId, orgRole]);
    });

    expect(users).toEqual([
      ["user-basia", "admin"],
      ["user-anna", "owner"],
    ]);
  });
});
