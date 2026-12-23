import type { GenericEndpointContext } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { storeSession, readUser, settings } = vi.hoisted(() => ({
  storeSession: vi.fn(),
  readUser: vi.fn(),
  settings: { auth: { twoFactor: true } },
}));

vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server-registry.generated")>()),
  gatoConfig: settings,
  authPlugins: [],
}));
vi.mock("@/env", () => ({
  env: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: {
      findFirst: async () => ({ organizationId: "org-default" }),
    },
    user: {
      findUnique: readUser,
      findUniqueOrThrow: readUser,
      findFirst: readUser,
      findFirstOrThrow: readUser,
    },
  },
  authPrisma: {
    session: { create: storeSession },
    user: { findFirst: async () => ({ id: "user-1", banned: false }) },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/features/organizations/services/service-mode-entry", () => ({
  trackServiceModeEntry: async () => undefined,
}));

import { auth } from "../index";

async function createSessionOutsideEndpoints(): Promise<unknown> {
  const context = await auth.$context;
  return context.internalAdapter.createSession("user-1");
}

async function runBefore(
  session: Record<string, unknown>,
  path: string,
): Promise<Record<string, unknown>> {
  const before = auth.options.databaseHooks?.session?.create?.before;
  const result = await before?.(
    { userId: "user-1", ...session } as never,
    { path, context: {} } as unknown as GenericEndpointContext,
  );
  return (result as { data: Record<string, unknown> }).data;
}

async function factorAfterEndpoint(path: string): Promise<unknown> {
  const user = { id: "user-1", twoFactorEnabled: false };
  await auth.options.hooks?.after?.({
    path,
    context: { newSession: { user, session: {} }, returned: undefined },
  } as never);
  return user.twoFactorEnabled;
}

beforeEach(() => {
  readUser.mockResolvedValue({ twoFactorEnabled: false, role: "user" });
  storeSession.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => data,
  );
});

describe("creating a session with auth.twoFactor on", () => {
  it("outside any endpoint is refused for a user with the factor and stores nothing", async () => {
    readUser.mockResolvedValue({ twoFactorEnabled: true, role: "user" });

    await expect(createSessionOutsideEndpoints()).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "SECOND_FACTOR_REQUIRED" },
    });
    expect(storeSession).not.toHaveBeenCalled();
  });

  it("outside any endpoint works for a user without the factor", async () => {
    expect(await createSessionOutsideEndpoints()).toMatchObject({
      userId: "user-1",
      activeOrganizationId: "org-default",
    });
  });

  it("stores nothing when the factor cannot be read", async () => {
    readUser.mockRejectedValue(new Error("database down"));

    await expect(createSessionOutsideEndpoints()).rejects.toThrow(
      "database down",
    );
    expect(storeSession).not.toHaveBeenCalled();
  });

  it("is refused on the path of the endpoint, not on the path of a listed neighbour", async () => {
    readUser.mockResolvedValue({ twoFactorEnabled: true, role: "user" });

    await expect(runBefore({}, "/callback/:id")).rejects.toMatchObject({
      body: { code: "SECOND_FACTOR_REQUIRED" },
    });
    await expect(runBefore({}, "/sign-in/social")).rejects.toMatchObject({
      body: { code: "SECOND_FACTOR_REQUIRED" },
    });
    expect(await runBefore({}, "/sign-in/email")).toMatchObject({
      userId: "user-1",
    });
  });
});

describe("the active organization of a new session", () => {
  it("stays when a session is replaced", async () => {
    expect(
      await runBefore({ activeOrganizationId: "org-b" }, "/two-factor/disable"),
    ).toMatchObject({ activeOrganizationId: "org-b" });
  });

  it.each([
    ["is absent", {}],
    ["is null", { activeOrganizationId: null }],
    ["is undefined", { activeOrganizationId: undefined }],
    ["is not a string", { activeOrganizationId: 7 }],
  ])("is the default one when the key %s", async (_case, session) => {
    expect(await runBefore(session, "/two-factor/disable")).toMatchObject({
      activeOrganizationId: "org-default",
    });
  });
});

describe("the factor of a new session after the endpoint", () => {
  it("is read again after a password sign-in", async () => {
    readUser.mockResolvedValue({ twoFactorEnabled: true });

    expect(await factorAfterEndpoint("/sign-in/email")).toBe(true);
  });

  it("fails a password sign-in when it cannot be read", async () => {
    readUser.mockRejectedValue(new Error("database down"));

    await expect(factorAfterEndpoint("/sign-in/email")).rejects.toThrow(
      "database down",
    );
  });

  it.each([
    "/magic-link/verify",
    "/callback/:id",
    "/two-factor/verify-totp",
    "/change-password",
  ])("needs no further read on %s", async (path) => {
    readUser.mockRejectedValue(new Error("database down"));

    expect(await factorAfterEndpoint(path)).toBe(false);
  });
});
