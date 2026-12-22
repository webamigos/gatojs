// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { installDevtoolsSink } from "@/shared/lib/devtools/probe";
import { hooksOf } from "./extension-hooks.fixture";
import { REQUEST_DATA_MODEL } from "./request-data-model.fixture";
import { clearSharedStores } from "./shared-stores.fixture";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

const TEXT = "[TENANT] Query outside the organization of the request";
const ORG_A = { organizationId: "org-a" };
const ORG_B = { organizationId: "org-b" };
const BY_USER = { where: { userId: "u-1" } };
const WARN = { security: { requestTenantGuard: "warn" } };
const ERROR = { security: { requestTenantGuard: "error" } };

async function loadGuard(config: unknown) {
  vi.resetModules();
  vi.doMock("@/gato.config", () => ({ default: config }));
  const scope = await import("../organization-scope");
  const request = await import("../request-organization");
  const extension = await import("../tenant-scope-extension");
  const lock = await import("../organization-lock");
  return { ...scope, ...request, ...extension, ...lock };
}

type Guard = Awaited<ReturnType<typeof loadGuard>>;
type Query = (args: unknown) => Promise<unknown>;

const TODAY_SCOPED_MODELS = ["Customer", "Invoice"];

function ask(
  guard: Guard,
  model: string,
  operation: string,
  args: unknown,
  query: Query = async () => "rows",
) {
  return guard.guardTenantQuery(
    { model, operation, args, query },
    (name) => TODAY_SCOPED_MODELS.includes(name),
    undefined,
    REQUEST_DATA_MODEL,
  );
}

function memberByUser(guard: Guard, query?: Query, operation = "findMany") {
  return ask(guard, "Member", operation, BY_USER, query);
}

function recordDevtools(): unknown[] {
  const recorded: unknown[] = [];
  installDevtoolsSink(
    { record: (kind, data) => void recorded.push({ kind, data }) },
    vi.fn(),
  );
  return recorded;
}

function transactionOf(guard: Guard) {
  const statements: Prisma.Sql[] = [];
  const tx = {
    $executeRaw: (statement: Prisma.Sql) =>
      guard.guardRawQuery("$executeRaw", statement, async (args) => {
        statements.push(args as Prisma.Sql);
        return 1;
      }),
  };
  return { tx, statements };
}

beforeEach(() => {
  clearSharedStores();
  mockLogger.debug.mockReset();
  mockLogger.info.mockReset();
  mockLogger.warn.mockReset();
  mockLogger.error.mockReset();
});

afterEach(() => {
  clearSharedStores();
  vi.doUnmock("@/gato.config");
  vi.resetModules();
});

const NEW_RULE_VIOLATIONS: [string, string, string, unknown][] = [
  ["a member of any organization", "Member", "findMany", BY_USER],
  ["an invitation by its id", "Invitation", "delete", { where: { id: "i-1" } }],
  [
    "a filter of another organization",
    "Invoice",
    "findMany",
    { where: { organizationId: "org-b" } },
  ],
  [
    "a row of another organization",
    "Invoice",
    "create",
    { data: { organizationId: "org-b" } },
  ],
  [
    "an unfiltered nested read",
    "Customer",
    "findMany",
    { where: { organizationId: "org-a" }, include: { invoices: true } },
  ],
  [
    "a relation filter of another organization",
    "Invoice",
    "findMany",
    {
      where: {
        organizationId: "org-a",
        customer: { organizationId: "org-b" },
      },
    },
  ],
  [
    "a negated filter of the own organization",
    "Invoice",
    "findMany",
    {
      where: {
        organizationId: "org-a",
        NOT: { customer: { organizationId: "org-a" } },
      },
    },
  ],
  [
    "a nested write to another organization",
    "User",
    "update",
    {
      where: { id: "u-1" },
      data: { members: { create: { organizationId: "org-b" } } },
    },
  ],
];

describe("a new request rule", () => {
  it.each(NEW_RULE_VIOLATIONS)(
    "in warn mode warns about %s and runs it unchanged",
    async (_label, model, operation, args) => {
      const guard = await loadGuard(WARN);
      const query = vi.fn<Query>(async () => ["row"]);

      await expect(
        guard.runInRequestOrganization(ORG_A, () =>
          ask(guard, model, operation, args, query),
        ),
      ).resolves.toEqual(["row"]);

      expect(query).toHaveBeenCalledTimes(1);
      expect(query.mock.calls[0]?.[0]).toBe(args);
      expect(mockLogger.warn.mock.calls).toEqual([
        [
          TEXT,
          {
            code: "TENANT_GUARD_WARNING",
            model,
            operation,
            rule: "outside-request-organization",
            callSite: null,
          },
        ],
      ]);
    },
  );

  it.each(NEW_RULE_VIOLATIONS)(
    "in error mode refuses %s without a warning",
    async (_label, model, operation, args) => {
      const guard = await loadGuard(ERROR);
      const query = vi.fn<Query>(async () => ["row"]);

      await expect(
        guard.runInRequestOrganization(ORG_A, () =>
          ask(guard, model, operation, args, query),
        ),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        model,
        operation,
        message: expect.stringContaining(
          " is outside the organization of this request. ",
        ),
      });

      expect(query).not.toHaveBeenCalled();
      expect(mockLogger.warn).not.toHaveBeenCalled();
    },
  );
});

describe("the mode in src/gato.config.ts", () => {
  it.each([
    ["an empty config", {}],
    ["other security settings", { security: { csp: { mode: "off" } } }],
  ])("is warn for %s", async (_label, config) => {
    const guard = await loadGuard(config);

    await guard.runInRequestOrganization(ORG_A, async () => {
      await expect(memberByUser(guard)).resolves.toBe("rows");
      await expect(
        guard.guardRawQuery("$queryRaw", ["SELECT 1"], async () => "raw"),
      ).resolves.toBe("raw");
    });

    expect(mockLogger.warn).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["error", ERROR],
    ["a wrong value", { security: { requestTenantGuard: "strict" } }],
  ])("refuses queries and raw SQL for %s", async (_label, config) => {
    const guard = await loadGuard(config);
    const query = vi.fn<Query>(async () => "rows");

    await guard.runInRequestOrganization(ORG_A, async () => {
      await expect(memberByUser(guard, query)).rejects.toMatchObject({
        name: "TenantScopeError",
        message:
          "member.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
      });
      await expect(
        guard.guardRawQuery("$queryRaw", ["SELECT 1"], query),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        message:
          "$queryRaw is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.",
      });
    });

    expect(query).not.toHaveBeenCalled();
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });
});

describe("the extension in warn mode", () => {
  const internalParams = {
    callsite: {
      getLocation: () => ({
        fileName: "/app/src/x.ts",
        lineNumber: 7,
        columnNumber: 3,
      }),
    },
  };

  it("warns with the call site of a model query", async () => {
    const guard = await loadGuard(WARN);

    await expect(
      guard.runInRequestOrganization(ORG_A, () =>
        hooksOf(guard.tenantScopeExtension).$allModels.$allOperations({
          model: "Member",
          operation: "findMany",
          args: BY_USER,
          query: async () => ["row"],
          __internalParams: internalParams,
        }),
      ),
    ).resolves.toEqual(["row"]);

    expect(mockLogger.warn.mock.calls).toEqual([
      [
        TEXT,
        {
          code: "TENANT_GUARD_WARNING",
          model: "Member",
          operation: "findMany",
          rule: "outside-request-organization",
          callSite: "/app/src/x.ts:7",
        },
      ],
    ]);
  });

  it("runs the query when its call site cannot be read", async () => {
    const guard = await loadGuard(WARN);

    await expect(
      guard.runInRequestOrganization(ORG_A, () =>
        hooksOf(guard.tenantScopeExtension).$allModels.$allOperations({
          model: "Member",
          operation: "findMany",
          args: BY_USER,
          query: async () => ["row"],
          __internalParams: {
            callsite: {
              getLocation: () => {
                throw new Error("no stack");
              },
            },
          },
        }),
      ),
    ).resolves.toEqual(["row"]);

    expect(mockLogger.warn.mock.calls).toEqual([
      [
        TEXT,
        {
          code: "TENANT_GUARD_WARNING",
          model: "Member",
          operation: "findMany",
          rule: "outside-request-organization",
          callSite: null,
        },
      ],
    ]);
  });

  it.each([
    "$queryRaw",
    "$executeRaw",
    "$queryRawUnsafe",
    "$executeRawUnsafe",
  ] as const)("warns about %s and runs it unchanged", async (operation) => {
    const guard = await loadGuard(WARN);
    const args = ["SELECT 1"];
    const query = vi.fn<Query>(async () => "raw");

    await expect(
      guard.runInRequestOrganization(ORG_A, () =>
        hooksOf(guard.tenantScopeExtension)[operation]({
          operation,
          args,
          query,
        }),
      ),
    ).resolves.toBe("raw");

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]).toBe(args);
    expect(mockLogger.warn.mock.calls).toEqual([
      [
        TEXT,
        {
          code: "TENANT_GUARD_WARNING",
          model: "$raw",
          operation,
          rule: "raw-query-in-request",
          callSite: null,
        },
      ],
    ]);
  });

  it("refuses a query of a core model without an organization filter", async () => {
    const guard = await loadGuard(WARN);
    const query = vi.fn<Query>(async () => "rows");

    await expect(
      guard.runInRequestOrganization(ORG_A, () =>
        hooksOf(guard.tenantScopeExtension).$allModels.$allOperations({
          model: "OrganizationModuleSetup",
          operation: "findMany",
          args: {},
          query,
        }),
      ),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message:
        "Query OrganizationModuleSetup.findMany has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
    });

    expect(query).not.toHaveBeenCalled();
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("gives no warning for the client of better-auth", async () => {
    const guard = await loadGuard(WARN);
    const hooks = hooksOf(guard.authTenantScopeExtension);

    await guard.runInRequestOrganization(ORG_A, async () => {
      await expect(
        hooks.$allModels.$allOperations({
          model: "Member",
          operation: "findMany",
          args: BY_USER,
          query: async () => "rows",
        }),
      ).resolves.toBe("rows");
      await expect(
        hooks.$queryRaw({
          operation: "$queryRaw",
          args: ["SELECT 1"],
          query: async () => "raw",
        }),
      ).resolves.toBe("raw");
    });

    expect(mockLogger.warn).not.toHaveBeenCalled();
  });
});

describe("queries in warn mode that need no warning", () => {
  it.each<[string, string, string, unknown]>([
    [
      "the own organization",
      "Invoice",
      "findMany",
      { where: { organizationId: "org-a" }, include: { customer: true } },
    ],
    [
      "the own members",
      "Member",
      "findMany",
      { where: { organizationId: "org-a", userId: "u-1" } },
    ],
    ["a user", "User", "update", { where: { id: "u-1" }, data: { name: "X" } }],
  ])("runs a query of %s", async (_label, model, operation, args) => {
    const guard = await loadGuard(WARN);
    const recorded = recordDevtools();

    await expect(
      guard.runInRequestOrganization(ORG_A, () =>
        ask(guard, model, operation, args),
      ),
    ).resolves.toBe("rows");

    expect(mockLogger.warn).not.toHaveBeenCalled();
    expect(recorded).toEqual([]);
  });

  it("runs queries and raw SQL without a scope", async () => {
    const guard = await loadGuard(WARN);

    await expect(memberByUser(guard)).resolves.toBe("rows");
    await expect(
      guard.guardRawQuery("$queryRaw", ["SELECT 1"], async () => "raw"),
    ).resolves.toBe("raw");

    expect(mockLogger.warn).not.toHaveBeenCalled();
  });
});

describe("the check for a missing organization filter in warn mode", () => {
  it.each<[string, unknown, string]>([
    ["findMany", {}, "Query Invoice.findMany has no organizationId filter."],
    [
      "findMany",
      undefined,
      "Query Invoice.findMany has no organizationId filter.",
    ],
    [
      "findMany",
      { where: { organizationId: { not: "org-a" } } },
      "Query Invoice.findMany has no organizationId filter.",
    ],
    [
      "findMany",
      { where: { OR: [{ organizationId: "org-a" }, { number: "1" }] } },
      "Query Invoice.findMany has no organizationId filter.",
    ],
    [
      "findMany",
      { where: { customer: { organizationId: "org-b" } } },
      "Query Invoice.findMany has no organizationId filter.",
    ],
    [
      "update",
      { where: { id: "inv-1" }, data: { number: "2" } },
      "Query Invoice.update has no organizationId filter.",
    ],
    [
      "deleteMany",
      {},
      "Query Invoice.deleteMany has no organizationId filter.",
    ],
    [
      "create",
      { data: { number: "1" } },
      "Query Invoice.create has no organizationId filter.",
    ],
    [
      "createMany",
      { data: [{ organizationId: "org-a" }, { number: "2" }] },
      "Query Invoice.createMany has no organizationId filter.",
    ],
  ])("still refuses invoice.%s with %j", async (operation, args, message) => {
    const guard = await loadGuard(WARN);
    const recorded = recordDevtools();
    const query = vi.fn<Query>(async () => "rows");

    await expect(
      guard.runInRequestOrganization(ORG_A, () =>
        ask(guard, "Invoice", operation, args, query),
      ),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message: `${message} Add an organization filter or use withoutTenantScope(reason, …).`,
    });

    expect(query).not.toHaveBeenCalled();
    expect(mockLogger.warn).not.toHaveBeenCalled();
    expect(recorded).toEqual([
      {
        kind: "tenant-scope",
        data: { model: "Invoice", operation, outcome: "refused", reason: null },
      },
    ]);
  });

  it("refuses the switch to another organization", async () => {
    const guard = await loadGuard(WARN);
    const fn = vi.fn(async () => "x");

    await expect(
      guard.runInRequestOrganization(ORG_A, () =>
        guard.runInRequestOrganization(ORG_B, fn),
      ),
    ).rejects.toThrow(
      "runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.",
    );
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("an organization job in warn mode", () => {
  it.each<[string, (guard: Guard, fn: () => Promise<void>) => Promise<void>]>([
    ["alone", (guard, fn) => guard.runInOrganizationScope("org-a", fn)],
    [
      "inside a request",
      (guard, fn) =>
        guard.runInRequestOrganization(ORG_A, () =>
          guard.runInOrganizationScope("org-a", fn),
        ),
    ],
    [
      "around a request",
      (guard, fn) =>
        guard.runInOrganizationScope("org-a", () =>
          guard.runInRequestOrganization(ORG_A, fn),
        ),
    ],
  ])("keeps every job rule %s", async (_label, enter) => {
    const guard = await loadGuard(WARN);
    const query = vi.fn<Query>(async () => "rows");
    const { tx, statements } = transactionOf(guard);

    await enter(guard, async () => {
      await expect(memberByUser(guard, query)).rejects.toMatchObject({
        name: "TenantScopeError",
        message: "member.findMany outside job organization",
      });
      await expect(
        ask(
          guard,
          "Invoice",
          "findMany",
          { where: { organizationId: "org-b" } },
          query,
        ),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        message: "invoice.findMany outside job organization",
      });
      await expect(
        guard.guardRawQuery("$queryRaw", ["SELECT 1"], query),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        message: "$queryRaw is not allowed in an organization job",
      });
      await expect(
        guard.withoutTenantScope("compare", async () => "x"),
      ).rejects.toThrow(
        "withoutTenantScope is not allowed in an organization job",
      );
      await expect(
        guard.lockForOrganization(tx, "org-b", "webhooks.endpoints"),
      ).rejects.toThrow(
        "lockForOrganization cannot lock another organization inside an organization job",
      );
    });

    expect(query).not.toHaveBeenCalled();
    expect(statements).toEqual([]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });
});

describe("withoutTenantScope in warn mode", () => {
  it("gives no warning and keeps the record of the exit", async () => {
    const guard = await loadGuard(WARN);
    const recorded = recordDevtools();

    await guard.runInRequestOrganization(ORG_A, () =>
      guard.withoutTenantScope("compare", async () => {
        await expect(memberByUser(guard)).resolves.toBe("rows");
        await expect(ask(guard, "Invoice", "findMany", {})).resolves.toBe(
          "rows",
        );
        await expect(
          guard.guardRawQuery("$queryRaw", ["SELECT 1"], async () => "raw"),
        ).resolves.toBe("raw");
      }),
    );

    expect(mockLogger.warn).not.toHaveBeenCalled();
    expect(recorded).toEqual([
      {
        kind: "tenant-scope",
        data: {
          model: "Invoice",
          operation: "findMany",
          outcome: "bypass",
          reason: "compare",
        },
      },
    ]);
  });

  it("ends for a scope entered inside it, which warns again", async () => {
    const guard = await loadGuard(WARN);
    const read = (organizationId: string) =>
      ask(guard, "Invoice", "findMany", { where: { organizationId } });

    await guard.runInRequestOrganization(ORG_A, () =>
      guard.withoutTenantScope("event of another organization", () =>
        guard.runInRequestOrganization(ORG_B, async () => {
          await expect(read("org-b")).resolves.toBe("rows");
          expect(mockLogger.warn).not.toHaveBeenCalled();
          await expect(read("org-a")).resolves.toBe("rows");
        }),
      ),
    );

    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
  });
});

describe("lockForOrganization in warn mode", () => {
  const LOCK_SQL = "SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))";

  it("takes the lock of the scope's organization without a warning", async () => {
    const guard = await loadGuard(WARN);
    const recorded = recordDevtools();
    const { tx, statements } = transactionOf(guard);

    await guard.runInRequestOrganization(ORG_A, () =>
      guard.lockForOrganization(tx, "org-a", "webhooks.endpoints"),
    );

    expect(statements).toHaveLength(1);
    expect(statements[0]?.sql).toBe(LOCK_SQL);
    expect(statements[0]?.values).toEqual(["webhooks.endpoints", "org-a"]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
    expect(recorded).toEqual([]);
  });

  it("warns about the lock of another organization like about other raw SQL", async () => {
    const guard = await loadGuard(WARN);
    const { tx, statements } = transactionOf(guard);

    await guard.runInRequestOrganization(ORG_A, () =>
      guard.lockForOrganization(tx, "org-b", "webhooks.endpoints"),
    );

    expect(statements).toHaveLength(1);
    expect(statements[0]?.values).toEqual(["webhooks.endpoints", "org-b"]);
    expect(mockLogger.warn.mock.calls).toEqual([
      [
        TEXT,
        {
          code: "TENANT_GUARD_WARNING",
          model: "$raw",
          operation: "$executeRaw",
          rule: "raw-query-in-request",
          callSite: null,
        },
      ],
    ]);
  });
});

describe("the warning", () => {
  it("is logged once for a query and again for another operation", async () => {
    const guard = await loadGuard(WARN);
    const query = vi.fn<Query>(async () => "rows");

    await guard.runInRequestOrganization(ORG_A, async () => {
      await memberByUser(guard, query);
      await memberByUser(guard, query);
      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
      await memberByUser(guard, query, "count");
    });

    expect(query).toHaveBeenCalledTimes(3);
    expect(mockLogger.warn).toHaveBeenCalledTimes(2);
    expect(mockLogger.warn).toHaveBeenLastCalledWith(TEXT, {
      code: "TENANT_GUARD_WARNING",
      model: "Member",
      operation: "count",
      rule: "outside-request-organization",
      callSite: null,
    });
  });

  it("is logged once for all copies of the module", async () => {
    const copyA = await loadGuard(WARN);
    const copyB = await loadGuard(WARN);
    expect(copyA.guardTenantQuery).not.toBe(copyB.guardTenantQuery);

    await copyA.runInRequestOrganization(ORG_A, async () => {
      await expect(memberByUser(copyA)).resolves.toBe("rows");
      await expect(memberByUser(copyB)).resolves.toBe("rows");
    });

    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
  });

  it("leaves the error of the database as it is", async () => {
    const guard = await loadGuard(WARN);

    await expect(
      guard.runInRequestOrganization(ORG_A, () =>
        memberByUser(guard, async () => {
          throw new Error("connection lost");
        }),
      ),
    ).rejects.toThrow(new Error("connection lost"));
  });

  it("holds no value of a filter, of data or of raw SQL", async () => {
    const guard = await loadGuard(WARN);
    const recorded = recordDevtools();

    await guard.runInRequestOrganization(ORG_A, async () => {
      await ask(guard, "Member", "findMany", {
        where: { userId: "secret-user" },
      });
      await ask(guard, "Invoice", "create", {
        data: { organizationId: "secret-org", number: "secret-number" },
      });
      await guard.guardRawQuery(
        "$queryRawUnsafe",
        ["SELECT 'secret-sql'", "secret-param"],
        async () => "raw",
      );
    });

    expect(mockLogger.warn).toHaveBeenCalledTimes(3);
    expect(recorded).toHaveLength(3);
    expect(
      JSON.stringify([
        mockLogger.debug.mock.calls,
        mockLogger.info.mock.calls,
        mockLogger.warn.mock.calls,
        mockLogger.error.mock.calls,
        recorded,
      ]),
    ).not.toContain("secret-");
  });
});

describe("the dev console record in warn mode", () => {
  it("is made every time, also when the log line is skipped", async () => {
    const guard = await loadGuard(WARN);
    const recorded = recordDevtools();
    const warned = {
      kind: "tenant-scope",
      data: {
        model: "Member",
        operation: "findMany",
        outcome: "warned",
        reason: "outside-request-organization",
      },
    };

    await guard.runInRequestOrganization(ORG_A, async () => {
      await memberByUser(guard);
      await memberByUser(guard);
    });

    expect(recorded).toEqual([warned, warned]);
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
  });

  it("is made every time for raw SQL", async () => {
    const guard = await loadGuard(WARN);
    const recorded = recordDevtools();
    const warned = {
      kind: "tenant-scope",
      data: {
        model: "$raw",
        operation: "$queryRaw",
        outcome: "warned",
        reason: "raw-query-in-request",
      },
    };

    await guard.runInRequestOrganization(ORG_A, async () => {
      await guard.guardRawQuery("$queryRaw", ["SELECT 1"], async () => "raw");
      await guard.guardRawQuery("$queryRaw", ["SELECT 1"], async () => "raw");
    });

    expect(recorded).toEqual([warned, warned]);
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
  });
});
