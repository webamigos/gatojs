// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { getOrgContext, NoOrganizationError } from "../org-context";
import { can } from "../permissions";
import {
  runWithRequestPrincipal,
  type RequestPrincipal,
} from "../request-principal";
import type { UserRole } from "../roles";
import { DELETE_OTHERS } from "./member-role-fixture";
import {
  addMember,
  ANNA,
  annaSession,
  banUser,
  BASIA,
  basiaInA,
  database,
  databaseReads,
  failMemberReads,
  forgetDatabaseReads,
  ORG_A,
  ORG_B,
  removeMember,
  seedDatabase,
  setMemberRole,
} from "./request-principal-fixture";

function contextOf(principal: RequestPrincipal) {
  return runWithRequestPrincipal(principal, () => getOrgContext());
}

function refusal(): Promise<unknown> {
  return getOrgContext().catch((error: unknown) => error);
}

beforeEach(() => {
  seedDatabase();
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue(annaSession());
  mockRedirect.mockClear();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("getOrgContext under a request principal", () => {
  it("is exactly the member of the principal's organization, and reads no session", async () => {
    await expect(contextOf(basiaInA())).resolves.toStrictEqual({
      userId: "user-basia",
      organizationId: "org-a",
      orgRole: "admin",
      memberRole: "admin",
      userRole: "user",
      serviceMode: false,
      impersonatedBy: null,
      timezone: "Europe/Warsaw",
    });
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("works without any browser session", async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(contextOf(basiaInA())).resolves.toMatchObject({
      userId: "user-basia",
      organizationId: "org-a",
    });
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("never carries the impersonator of the browser session", async () => {
    const session = annaSession(ORG_A);
    mockGetSession.mockResolvedValue({
      ...session,
      session: { ...session.session, impersonatedBy: "user-boss" },
    });

    await expect(contextOf(basiaInA())).resolves.toMatchObject({
      userId: "user-basia",
      impersonatedBy: null,
    });
  });

  it("falls back to UTC when neither the organization nor the project names a timezone", async () => {
    database.tables.organizations = [{ id: ORG_A, name: "A", timezone: null }];

    await expect(contextOf(basiaInA())).resolves.toMatchObject({
      timezone: "UTC",
    });
  });

  it("reads the session again once the run ended", async () => {
    await contextOf(basiaInA());

    await expect(getOrgContext()).resolves.toStrictEqual({
      userId: "user-anna",
      organizationId: "org-b",
      orgRole: "member",
      memberRole: "member",
      userRole: "superadmin",
      serviceMode: false,
      impersonatedBy: null,
      timezone: "America/New_York",
    });
  });
});

describe("the organization role under a request principal", () => {
  it("resolves the project role accountant to its base and its grant", async () => {
    setMemberRole(BASIA, "accountant");

    const context = await contextOf(basiaInA());

    expect(context).toMatchObject({
      orgRole: "member",
      memberRole: "accountant",
    });
    expect(can(context, DELETE_OTHERS)).toBe(true);
  });

  it("treats a role the project no longer declares as a plain member", async () => {
    setMemberRole(BASIA, "retired-role");

    const context = await contextOf(basiaInA());

    expect(context).toMatchObject({
      orgRole: "member",
      memberRole: "retired-role",
      userRole: "user",
    });
    expect(can(context, DELETE_OTHERS)).toBe(false);
  });

  it("stays the same inside one run and is read again for the next one: admin, then member", async () => {
    const principal = basiaInA();
    const inside = await runWithRequestPrincipal(principal, async () => {
      const first = await getOrgContext();
      setMemberRole(BASIA, "member");
      const second = await getOrgContext();
      return [first.orgRole, second.orgRole, second.memberRole];
    });
    const next = await contextOf(principal);

    expect(inside).toEqual(["admin", "admin", "admin"]);
    expect([next.orgRole, next.memberRole]).toEqual(["member", "member"]);
  });
});

describe("a global role under a request principal", () => {
  it.each<[UserRole]>([["user"], ["admin"], ["superadmin"]])(
    "account role %s is capped to user and gives a member no extra permission",
    async (accountRole) => {
      setMemberRole(BASIA, "member");
      database.tables.users = [
        { id: BASIA, role: accountRole, banned: false, banExpires: null },
      ];

      const context = await contextOf(basiaInA({ accountRole }));

      expect(context).toMatchObject({ userRole: "user", orgRole: "member" });
      expect(can(context, DELETE_OTHERS)).toBe(false);
    },
  );

  it("account role admin with the member role owner may do what an owner may", async () => {
    setMemberRole(BASIA, "owner");

    const context = await contextOf(basiaInA({ accountRole: "admin" }));

    expect(context).toMatchObject({ userRole: "user", orgRole: "owner" });
    expect(can(context, DELETE_OTHERS)).toBe(true);
  });
});

describe("a request principal that may not act in the organization", () => {
  it.each<[UserRole]>([["user"], ["admin"], ["superadmin"]])(
    "account role %s without a membership is refused, never put in service mode",
    async (accountRole) => {
      removeMember(BASIA);

      await expect(contextOf(basiaInA({ accountRole }))).rejects.toBeInstanceOf(
        NoOrganizationError,
      );
    },
  );

  it("a member of A is refused in B", async () => {
    await expect(
      contextOf(basiaInA({ organizationId: ORG_B })),
    ).rejects.toBeInstanceOf(NoOrganizationError);
  });

  it("is refused in the next run after the membership was removed", async () => {
    const principal = basiaInA();
    await contextOf(principal);
    removeMember(BASIA);

    await expect(contextOf(principal)).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
  });

  it("is refused when the user does not exist", async () => {
    await expect(
      contextOf(basiaInA({ userId: "user-nobody" })),
    ).rejects.toBeInstanceOf(NoOrganizationError);
  });

  it("is refused when the account is gone but its member row is still read", async () => {
    database.tables.users = [];

    await expect(contextOf(basiaInA())).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
  });

  it("is refused when the organization was deleted after the member row was read", async () => {
    database.tables.organizations = [];

    await expect(contextOf(basiaInA())).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
  });

  it.each([
    ["the user id is undefined", { userId: undefined }],
    ["the user id is empty", { userId: "" }],
    ["the organization id is undefined", { organizationId: undefined }],
    ["the organization id is empty", { organizationId: "" }],
  ])(
    "is refused when %s, instead of matching any member",
    async (_case, broken) => {
      await expect(
        contextOf({ ...basiaInA(), ...broken } as RequestPrincipal),
      ).rejects.toBeInstanceOf(NoOrganizationError);
    },
  );

  it("does not report a failing membership read as a missing membership", async () => {
    const outage = new Error("database unavailable");
    failMemberReads(outage);

    await expect(contextOf(basiaInA())).rejects.toBe(outage);
  });
});

describe("a suspended account under a request principal", () => {
  it("is refused while the suspension has no end", async () => {
    banUser(BASIA);

    await expect(contextOf(basiaInA())).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
  });

  it("is refused before the suspension ends", async () => {
    banUser(BASIA, new Date("2999-01-01T00:00:00.000Z"));

    await expect(contextOf(basiaInA())).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
  });

  it("acts again after the suspension ended", async () => {
    banUser(BASIA, new Date("2020-01-01T00:00:00.000Z"));

    await expect(contextOf(basiaInA())).resolves.toMatchObject({
      userId: "user-basia",
      orgRole: "admin",
    });
  });

  it("is refused in the next run when the suspension starts between two runs", async () => {
    const principal = basiaInA();
    await contextOf(principal);
    banUser(BASIA);

    await expect(contextOf(principal)).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
  });
});

describe("the database reads of one run of a request principal", () => {
  const ONE_READ_OF_EACH = ["member", "organization", "user"];

  it.each([
    [
      "one after the other",
      async () => [
        await getOrgContext(),
        await getOrgContext(),
        await getOrgContext(),
      ],
    ],
    [
      "at the same time",
      () => Promise.all([getOrgContext(), getOrgContext(), getOrgContext()]),
    ],
  ])("are one of each table for three calls %s", async (_order, read) => {
    const contexts = await runWithRequestPrincipal(basiaInA(), read);

    expect(databaseReads()).toEqual(ONE_READ_OF_EACH);
    expect(contexts.map(({ orgRole }) => orgRole)).toEqual([
      "admin",
      "admin",
      "admin",
    ]);
  });

  it("are done again by the next run of the same principal object", async () => {
    const principal = basiaInA();

    await contextOf(principal);
    await contextOf(principal);

    expect(databaseReads()).toEqual([
      "member",
      "member",
      "organization",
      "organization",
      "user",
      "user",
    ]);
  });

  it("are not shared by two runs of the same principal object at the same time", async () => {
    const principal = basiaInA();
    const [before, after] = await runWithRequestPrincipal(
      principal,
      async () => {
        await getOrgContext();
        setMemberRole(BASIA, "member");
        return Promise.all([getOrgContext(), contextOf(principal)]);
      },
    );

    expect([before.orgRole, after.orgRole]).toEqual(["admin", "member"]);
  });

  it("are not repeated by the outer run after a nested one of another principal", async () => {
    const seen = await runWithRequestPrincipal(basiaInA(), async () => {
      const outer = await getOrgContext();
      const inner = await contextOf(
        basiaInA({ userId: ANNA, organizationId: ORG_B }),
      );
      forgetDatabaseReads();
      const outerAgain = await getOrgContext();
      return [outer, inner, outerAgain].map(
        ({ userId, organizationId, orgRole }) => [
          userId,
          organizationId,
          orgRole,
        ],
      );
    });

    expect(seen).toEqual([
      ["user-basia", "org-a", "admin"],
      ["user-anna", "org-b", "member"],
      ["user-basia", "org-a", "admin"],
    ]);
    expect(databaseReads()).toEqual([]);
  });

  it.each([
    [
      "one after the other",
      async () => [await refusal(), await refusal(), await refusal()],
    ],
    ["at the same time", () => Promise.all([refusal(), refusal(), refusal()])],
  ])(
    "refuse each of three calls %s after one read of each table",
    async (_order, refuseThrice) => {
      removeMember(BASIA);

      const answers = await runWithRequestPrincipal(basiaInA(), refuseThrice);

      expect(answers).toHaveLength(3);
      for (const answer of answers) {
        expect(answer).toBeInstanceOf(NoOrganizationError);
      }
      expect(databaseReads()).toEqual(ONE_READ_OF_EACH);
    },
  );

  it("keep a refusal for the whole run, and let the next one in after the member came back", async () => {
    removeMember(BASIA);
    const principal = basiaInA();

    const answers = await runWithRequestPrincipal(principal, async () => {
      const first = await refusal();
      addMember(BASIA, "admin");
      return [first, await refusal()];
    });

    expect(answers[0]).toBeInstanceOf(NoOrganizationError);
    expect(answers[1]).toBeInstanceOf(NoOrganizationError);
    await expect(contextOf(principal)).resolves.toMatchObject({
      userId: "user-basia",
      orgRole: "admin",
    });
  });

  it("that fail do not fail the next run of the same principal object", async () => {
    const principal = basiaInA();
    const outage = new Error("database unavailable");
    failMemberReads(outage);
    await expect(contextOf(principal)).rejects.toBe(outage);

    seedDatabase();

    await expect(contextOf(principal)).resolves.toMatchObject({
      orgRole: "admin",
    });
  });
});

describe("the dev console under a request principal", () => {
  function captureRecords() {
    const records: { kind: string; data: unknown }[] = [];
    installDevtoolsSink(
      {
        record(kind, data) {
          records.push({ kind, data });
        },
      },
      () => undefined,
    );
    return records;
  }

  it("shows the context of the principal", async () => {
    const records = captureRecords();

    await contextOf(basiaInA({ accountRole: "superadmin" }));

    expect(records).toEqual([
      {
        kind: "context",
        data: {
          outcome: "ok",
          userId: "user-basia",
          organizationId: "org-a",
          orgRole: "admin",
          memberRole: "admin",
          roleKnown: true,
          userRole: "user",
          serviceMode: false,
        },
      },
    ]);
  });

  it("shows a refused principal without a role", async () => {
    removeMember(BASIA);
    const records = captureRecords();

    await contextOf(basiaInA({ accountRole: "superadmin" })).catch(
      () => undefined,
    );

    expect(records).toEqual([
      {
        kind: "context",
        data: {
          outcome: "no-organization",
          userId: "user-basia",
          organizationId: "org-a",
          orgRole: null,
          memberRole: null,
          roleKnown: false,
          userRole: "user",
          serviceMode: false,
        },
      },
    ]);
  });
});
