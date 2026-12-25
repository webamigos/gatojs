// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockRedirect } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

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

import { getAdminUserOrNull } from "../helpers";
import { ModuleAccessDeniedError } from "../module-access-denied-error";
import { runWithRequestPrincipal } from "../request-principal";
import type { UserRole } from "../roles";
import { getSelfContext } from "../self-context";
import {
  annaSession,
  basiaInA,
  seedDatabase,
} from "./request-principal-fixture";

beforeEach(() => {
  seedDatabase();
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue(annaSession());
  mockRedirect.mockClear();
});

describe("getAdminUserOrNull under a request principal", () => {
  it.each<[UserRole]>([["user"], ["admin"], ["superadmin"]])(
    "is null for account role %s, also with a superadmin's session cookie",
    async (accountRole) => {
      await expect(
        runWithRequestPrincipal(basiaInA({ accountRole }), () =>
          getAdminUserOrNull(),
        ),
      ).resolves.toBeNull();
    },
  );

  it("is null without a session, with no redirect to sign-in", async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(
      runWithRequestPrincipal(basiaInA(), () => getAdminUserOrNull()),
    ).resolves.toBeNull();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("is the superadmin of the session again once the run ended", async () => {
    await runWithRequestPrincipal(basiaInA(), () => getAdminUserOrNull());

    await expect(getAdminUserOrNull()).resolves.toMatchObject({
      id: "user-anna",
      role: "superadmin",
    });
  });
});

describe("getSelfContext under a request principal", () => {
  it("refuses instead of acting on the account of the session cookie", async () => {
    const refusal = await runWithRequestPrincipal(basiaInA(), () =>
      getSelfContext(),
    ).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(ModuleAccessDeniedError);
    expect(refusal).toHaveProperty("moduleKey", "account");
  });

  it("refuses the same way without a session", async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(
      runWithRequestPrincipal(basiaInA(), () => getSelfContext()),
    ).rejects.toBeInstanceOf(ModuleAccessDeniedError);
  });

  it("is the user of the session again once the run ended", async () => {
    await runWithRequestPrincipal(basiaInA(), () => getSelfContext()).catch(
      () => undefined,
    );

    await expect(getSelfContext()).resolves.toStrictEqual({
      scope: "self",
      userId: "user-anna",
      userRole: "superadmin",
      impersonatedBy: null,
    });
  });
});
