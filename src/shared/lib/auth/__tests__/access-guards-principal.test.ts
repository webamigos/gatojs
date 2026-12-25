// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockRedirect, mockNotFound } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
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

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { ModuleAccessDeniedError } from "../module-access-denied-error";
import { NoOrganizationError } from "../org-context";
import {
  runWithRequestPrincipal,
  type RequestPrincipal,
} from "../request-principal";
import {
  checkModuleAccess,
  requireModuleAccess,
} from "../require-module-access";
import { checkPermission, requirePermission } from "../require-permission";
import { DELETE_OTHERS } from "./member-role-fixture";
import {
  ANNA,
  annaSession,
  banUser,
  BASIA,
  basiaInA,
  databaseReads,
  failMemberReads,
  MANAGE_SETTINGS,
  ORG_A,
  removeMember,
  seedDatabase,
  setMemberRole,
  UNDECLARED_PERMISSION,
} from "./request-principal-fixture";

const BASIA_ADMIN_CONTEXT = {
  userId: "user-basia",
  organizationId: "org-a",
  orgRole: "admin",
  memberRole: "admin",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const GUARDS: [string, () => Promise<unknown>][] = [
  ["requireModuleAccess", () => requireModuleAccess("audit-logs")],
  ["checkModuleAccess", () => checkModuleAccess("audit-logs")],
  ["requirePermission", () => requirePermission(MANAGE_SETTINGS)],
  ["checkPermission", () => checkPermission(MANAGE_SETTINGS)],
];

function under<T>(
  guard: () => Promise<T>,
  overrides: Partial<RequestPrincipal> = {},
): Promise<T> {
  return runWithRequestPrincipal(basiaInA(overrides), guard);
}

function rejection(
  guard: () => Promise<unknown>,
  overrides: Partial<RequestPrincipal> = {},
): Promise<unknown> {
  return under(guard, overrides).then(
    () => "no refusal",
    (error: unknown) => error,
  );
}

function expectNoNavigation() {
  expect(mockRedirect).not.toHaveBeenCalled();
  expect(mockNotFound).not.toHaveBeenCalled();
}

beforeEach(() => {
  seedDatabase();
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue(annaSession(ORG_A));
  mockRedirect.mockClear();
  mockNotFound.mockClear();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("ModuleAccessDeniedError", () => {
  it("has a fixed name and carries the refused key", () => {
    const error = new ModuleAccessDeniedError("audit-logs");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ModuleAccessDeniedError");
    expect(error.moduleKey).toBe("audit-logs");
  });

  it("names the refused key in its message", () => {
    expect(new ModuleAccessDeniedError("uploads").message).toBe(
      "Module access denied: uploads",
    );
  });
});

describe("guards under a request principal with enough rights", () => {
  it.each(GUARDS)(
    "%s returns the context of the principal",
    async (_n, guard) => {
      await expect(under(guard)).resolves.toStrictEqual(BASIA_ADMIN_CONTEXT);
      expect(mockGetSession).not.toHaveBeenCalled();
    },
  );

  it("the grant of a project role opens a permission its base lacks", async () => {
    setMemberRole(BASIA, "accountant");

    await expect(
      under(() => requirePermission(DELETE_OTHERS)),
    ).resolves.toMatchObject({ orgRole: "member", memberRole: "accountant" });
    await expect(
      under(() => checkPermission(DELETE_OTHERS)),
    ).resolves.toMatchObject({ orgRole: "member", memberRole: "accountant" });
  });
});

describe("a member under a request principal", () => {
  beforeEach(() => {
    setMemberRole(BASIA, "member");
  });

  it.each([["user"], ["admin"], ["superadmin"]] as const)(
    "with account role %s gets ModuleAccessDeniedError from requireModuleAccess",
    async (accountRole) => {
      const error = await rejection(() => requireModuleAccess("audit-logs"), {
        accountRole,
      });

      expect(error).toBeInstanceOf(ModuleAccessDeniedError);
      expect(error).toMatchObject({ moduleKey: "audit-logs" });
      expectNoNavigation();
    },
  );

  it.each([["user"], ["admin"], ["superadmin"]] as const)(
    "with account role %s gets ModuleAccessDeniedError from requirePermission",
    async (accountRole) => {
      expect(
        await rejection(() => requirePermission(MANAGE_SETTINGS), {
          accountRole,
        }),
      ).toBeInstanceOf(ModuleAccessDeniedError);
      expectNoNavigation();
    },
  );

  it("gets null from checkModuleAccess and checkPermission", async () => {
    await expect(
      under(() => checkModuleAccess("audit-logs")),
    ).resolves.toBeNull();
    await expect(
      under(() => checkPermission(MANAGE_SETTINGS)),
    ).resolves.toBeNull();
    expectNoNavigation();
  });

  it("leaves a refused entry in the dev console", async () => {
    const records: { kind: string; data: unknown }[] = [];
    installDevtoolsSink(
      {
        record(kind, data) {
          records.push({ kind, data });
        },
      },
      () => undefined,
    );

    await rejection(() => requireModuleAccess("audit-logs"));

    expect(records.filter(({ kind }) => kind === "permission")).toEqual([
      {
        kind: "permission",
        data: {
          source: "requireModuleAccess",
          key: "audit-logs",
          userRole: "user",
          orgRole: "member",
          memberRole: "member",
          allowed: false,
          reason: "module-roles",
        },
      },
    ]);
  });
});

describe("what no organization role opens under a request principal", () => {
  beforeEach(() => {
    setMemberRole(BASIA, "owner");
  });

  it.each([
    ["an unknown module", () => requireModuleAccess("no-such-module")],
    ["a module for global admins", () => requireModuleAccess("users")],
    [
      "an undeclared permission",
      () => requirePermission(UNDECLARED_PERMISSION),
    ],
  ])(
    "%s is refused to a superadmin who owns the organization",
    async (_c, guard) => {
      expect(
        await rejection(guard, { accountRole: "superadmin" }),
      ).toBeInstanceOf(ModuleAccessDeniedError);
      expectNoNavigation();
    },
  );
});

describe("a request principal without a usable membership", () => {
  it.each(GUARDS)(
    "%s throws NoOrganizationError and does not redirect after the member left",
    async (_n, guard) => {
      removeMember(BASIA);

      expect(
        await rejection(guard, { accountRole: "superadmin" }),
      ).toBeInstanceOf(NoOrganizationError);
      expectNoNavigation();
    },
  );

  it.each(GUARDS)(
    "%s throws NoOrganizationError and does not redirect for a suspended account",
    async (_n, guard) => {
      banUser(BASIA);

      expect(await rejection(guard)).toBeInstanceOf(NoOrganizationError);
      expectNoNavigation();
    },
  );

  it.each(GUARDS)("%s passes a database failure on", async (_n, guard) => {
    const outage = new Error("database unavailable");
    failMemberReads(outage);

    expect(await rejection(guard)).toBe(outage);
  });
});

describe("many guards in one run of a principal", () => {
  const DECISIONS = {
    "module organizations": true,
    "module audit-logs": false,
    "module users": false,
    "module no-such-module": false,
    "permission delete-others": true,
    "permission manage-settings": false,
    "permission undeclared": false,
  };

  const CHECKS: [string, () => Promise<object | null>][] = [
    ["module organizations", () => checkModuleAccess("organizations")],
    ["module audit-logs", () => checkModuleAccess("audit-logs")],
    ["module users", () => checkModuleAccess("users")],
    ["module no-such-module", () => checkModuleAccess("no-such-module")],
    ["permission delete-others", () => checkPermission(DELETE_OTHERS)],
    ["permission manage-settings", () => checkPermission(MANAGE_SETTINGS)],
    ["permission undeclared", () => checkPermission(UNDECLARED_PERMISSION)],
  ];

  async function decision([name, check]: (typeof CHECKS)[number]) {
    return [name, (await check()) !== null] as const;
  }

  beforeEach(() => {
    setMemberRole(BASIA, "accountant");
  });

  it.each([
    [
      "one after the other",
      async () => {
        const decisions = [];
        for (const check of CHECKS) {
          decisions.push(await decision(check));
        }
        return decisions;
      },
    ],
    ["at the same time", () => Promise.all(CHECKS.map(decision))],
  ])(
    "that run %s decide each on its own and read each table once",
    async (_order, decide) => {
      const decisions = await under(decide);

      expect(Object.fromEntries(decisions)).toEqual(DECISIONS);
      expect(databaseReads()).toEqual(["member", "organization", "user"]);
    },
  );
});

describe("the guards once the run of a principal ended", () => {
  beforeEach(async () => {
    await under(() => requireModuleAccess("audit-logs"));
    const session = annaSession(ORG_A);
    mockGetSession.mockResolvedValue({
      ...session,
      user: { ...session.user, role: "user" },
    });
  });

  it("answer a page with notFound() again", async () => {
    setMemberRole(ANNA, "member");

    await expect(requireModuleAccess("audit-logs")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    await expect(requirePermission(MANAGE_SETTINGS)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("redirect a user without an organization again", async () => {
    removeMember(ANNA);

    await expect(requireModuleAccess("audit-logs")).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/no-organization",
      locale: "en",
    });
  });
});
