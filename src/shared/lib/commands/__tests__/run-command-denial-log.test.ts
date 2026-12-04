// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type * as DefineCommandModule from "../define-command";
import type * as RunCommandModule from "../run-command";

const { mockGetSession, mockGetOrgContext, mockLogger, runSpy } = vi.hoisted(
  () => ({
    mockGetSession: vi.fn(),
    mockGetOrgContext: vi.fn(),
    mockLogger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    runSpy: vi.fn(),
  }),
);

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: { getSession: (...args: unknown[]) => mockGetSession(...args) },
  },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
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
    { key: "probe", nav: [], routePrefixes: [], commands: ["probe.admin"] },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

let defineCommand: typeof DefineCommandModule.defineCommand;
let runCommand: typeof RunCommandModule.runCommand;

const ADMIN_CONTEXT = {
  userId: "admin-1",
  organizationId: "org-1",
  orgRole: "owner",
  userRole: "admin",
  serviceMode: false,
  timezone: "UTC",
};

function sessionFor(id: string, role: string) {
  return { user: { id, role }, session: { id: "session-1" } };
}

let builtCommand: ReturnType<typeof buildAdminCommand> | undefined;

function adminCommand() {
  builtCommand ??= buildAdminCommand();
  return builtCommand;
}

function buildAdminCommand() {
  return defineCommand({
    key: "probe.admin",
    module: "probe",
    access: "global-admin",
    input: z.object({ id: z.string() }),
    failureMessage: "Probe failed",
    deniedMessage: "Probe denied",
    run: (input, context) => runSpy(input, context),
  });
}

function warningsCarryingUserId(): unknown[] {
  return mockLogger.warn.mock.calls
    .map((call) => call[1] as Record<string, unknown> | undefined)
    .filter((attributes) => attributes !== undefined && "userId" in attributes);
}

beforeEach(async () => {
  vi.resetModules();
  builtCommand = undefined;
  ({ defineCommand } = await import("../define-command"));
  ({ runCommand } = await import("../run-command"));
  mockGetSession.mockReset();
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockResolvedValue(ADMIN_CONTEXT);
  Object.values(mockLogger).forEach((fn) => fn.mockReset());
  runSpy.mockReset();
  runSpy.mockResolvedValue({ success: true });
});

describe("runCommand denial log for global-admin commands", () => {
  it("logs one warning carrying the refused user's id and refuses with the denied message", async () => {
    mockGetSession.mockResolvedValue(sessionFor("member-42", "user"));

    const result = await runCommand(adminCommand(), { id: "x" }, undefined);

    expect(result).toEqual({ success: false, error: "Probe denied" });
    expect(warningsCarryingUserId()).toEqual([{ userId: "member-42" }]);
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("logs the id of the user who was refused, not of any other user", async () => {
    mockGetSession.mockResolvedValue(sessionFor("owner-7", "user"));

    await runCommand(adminCommand(), { id: "x" }, undefined);

    expect(warningsCarryingUserId()).toEqual([{ userId: "owner-7" }]);
  });

  it("logs one warning per refused attempt", async () => {
    mockGetSession.mockResolvedValue(sessionFor("member-42", "user"));

    await runCommand(adminCommand(), { id: "x" }, undefined);
    await runCommand(adminCommand(), { id: "y" }, undefined);

    expect(warningsCarryingUserId()).toHaveLength(2);
  });

  it("does not log a user id warning when an admin runs the command", async () => {
    mockGetSession.mockResolvedValue(sessionFor("admin-1", "admin"));

    const result = await runCommand(adminCommand(), { id: "x" }, undefined);

    expect(result).toEqual({ success: true });
    expect(warningsCarryingUserId()).toEqual([]);
  });

  it("does not log a user id warning for an unauthenticated caller", async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(
      runCommand(adminCommand(), { id: "x" }, undefined),
    ).rejects.toMatchObject({ digest: "NEXT_REDIRECT;replace;/sign-in;307;" });

    expect(warningsCarryingUserId()).toEqual([]);
  });
});
