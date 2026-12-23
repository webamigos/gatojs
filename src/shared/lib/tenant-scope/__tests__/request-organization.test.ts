// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import * as tenantScope from "@/shared/lib/tenant-scope";
import {
  currentOrganizationScope,
  runInOrganizationScope,
} from "../organization-scope";
import {
  currentRequestOrganization,
  registerRequestOrganizationReader,
  runInRequestOrganization,
} from "../request-organization";
import {
  authTenantScopeExtension,
  guardRawQuery,
  tenantScopeExtension,
  withoutTenantScope,
} from "../tenant-scope-extension";
import { hooksOf } from "./extension-hooks.fixture";

const SWITCH_REFUSED =
  "runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.";
const BLANK_REFUSED = "runInRequestOrganization needs an organization id";
const MEMBER_REFUSED =
  "member.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).";

const ORG_A = { organizationId: "org-a" };
const ORG_B = { organizationId: "org-b" };

function askThrough(
  extension: unknown,
  model: string,
  operation: string,
  args: unknown,
  query: (args: unknown) => Promise<unknown> = async () => "rows",
) {
  return hooksOf(extension).$allModels.$allOperations({
    model,
    operation,
    args,
    query,
  });
}

function memberByUser(query?: () => Promise<unknown>) {
  return askThrough(
    tenantScopeExtension,
    "Member",
    "findMany",
    { where: { userId: "u-1" } },
    query,
  );
}

function invoicesOf(organizationId: string, query?: () => Promise<unknown>) {
  return askThrough(
    tenantScopeExtension,
    "Invoice",
    "findMany",
    { where: { organizationId } },
    query,
  );
}

function updateUser() {
  return askThrough(tenantScopeExtension, "User", "update", {
    where: { id: "u-1" },
    data: { name: "X" },
  });
}

// WHY: a Prisma query runs only when it is awaited, so an eager fake would hide a scope that
// closes before the query starts.
function lazy<T>(run: () => Promise<T>): Promise<T> {
  const thenable = {
    then: (
      onDone: (value: T) => unknown,
      onError: (error: unknown) => unknown,
    ) => run().then(onDone, onError),
  };
  return thenable as unknown as Promise<T>;
}

const readerValues: { first?: string; second?: string } = {};
registerRequestOrganizationReader(() => readerValues.first);
registerRequestOrganizationReader(() => readerValues.second);

afterEach(() => {
  readerValues.first = undefined;
  readerValues.second = undefined;
  removeDevtoolsSink();
});

describe("runInRequestOrganization", () => {
  it("is exported by the index", () => {
    expect(tenantScope.runInRequestOrganization).toBe(runInRequestOrganization);
  });

  it("gives the organization to fn, also after an await, and returns its value", async () => {
    const seen: (string | undefined)[] = [];

    const result = await runInRequestOrganization(ORG_A, async () => {
      seen.push(currentRequestOrganization());
      await new Promise((resolve) => setTimeout(resolve, 1));
      seen.push(currentRequestOrganization());
      return "done";
    });

    expect(result).toBe("done");
    expect(seen).toEqual(["org-a", "org-a"]);
    expect(currentRequestOrganization()).toBeUndefined();
  });

  it("is not an organization job", async () => {
    const jobScope = await runInRequestOrganization(ORG_A, async () =>
      currentOrganizationScope(),
    );

    expect(jobScope).toBeUndefined();
  });

  it("covers a lazy query that fn returns without awaiting it", async () => {
    const query = vi.fn(async () => "rows");

    await expect(
      runInRequestOrganization(ORG_A, () => lazy(() => memberByUser(query))),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message: MEMBER_REFUSED,
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("leaves no scope after fn throws", async () => {
    await expect(
      runInRequestOrganization(ORG_A, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(currentRequestOrganization()).toBeUndefined();
    await expect(memberByUser()).resolves.toBe("rows");
  });

  it.each(["", " ", "\t\n"])("refuses the blank id %j", async (id) => {
    const fn = vi.fn(async () => "x");

    await expect(
      runInRequestOrganization({ organizationId: id }, fn),
    ).rejects.toThrow(new Error(BLANK_REFUSED));
    expect(fn).not.toHaveBeenCalled();
  });

  it("refuses to switch the organization inside a request", async () => {
    const fn = vi.fn(async () => "x");

    await expect(
      runInRequestOrganization(ORG_A, () =>
        runInRequestOrganization(ORG_B, fn),
      ),
    ).rejects.toThrow(new Error(SWITCH_REFUSED));
    expect(fn).not.toHaveBeenCalled();
  });

  it("refuses to switch the organization inside a job", async () => {
    const fn = vi.fn(async () => "x");

    await expect(
      runInOrganizationScope("org-a", () =>
        runInRequestOrganization(ORG_B, fn),
      ),
    ).rejects.toThrow(new Error(SWITCH_REFUSED));
    expect(fn).not.toHaveBeenCalled();
  });

  it("refuses to switch the organization that a reader gives", async () => {
    const fn = vi.fn(async () => "x");
    readerValues.first = "org-a";

    await expect(runInRequestOrganization(ORG_B, fn)).rejects.toThrow(
      new Error(SWITCH_REFUSED),
    );
    expect(fn).not.toHaveBeenCalled();
  });

  it("runs the same organization inside a request, a job and a reader's scope", async () => {
    const nested = () => runInRequestOrganization(ORG_A, async () => "x");

    await expect(runInRequestOrganization(ORG_A, nested)).resolves.toBe("x");
    await expect(runInOrganizationScope("org-a", nested)).resolves.toBe("x");
    readerValues.first = "org-a";
    await expect(nested()).resolves.toBe("x");
  });

  it("keeps 50 parallel requests of two organizations apart", async () => {
    const request = (organizationId: string) =>
      runInRequestOrganization({ organizationId }, async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return Promise.all([
          invoicesOf("org-a", async () => currentRequestOrganization()).catch(
            () => "refused",
          ),
          invoicesOf("org-b", async () => currentRequestOrganization()).catch(
            () => "refused",
          ),
        ]);
      });

    const pairs = await Promise.all(
      Array.from({ length: 25 }, () =>
        Promise.all([request("org-a"), request("org-b")]),
      ),
    );

    expect(pairs).toHaveLength(25);
    expect(pairs).toEqual(
      Array.from({ length: 25 }, () => [
        ["org-a", "refused"],
        ["refused", "org-b"],
      ]),
    );
    expect(currentRequestOrganization()).toBeUndefined();
  });
});

describe("request organization readers", () => {
  it("gives undefined when no reader knows an organization", () => {
    expect(currentRequestOrganization()).toBeUndefined();
  });

  it("asks the next reader when the first one gives undefined", () => {
    readerValues.second = "org-a";

    expect(currentRequestOrganization()).toBe("org-a");
  });

  it("asks the first reader when the last one gives undefined", () => {
    readerValues.first = "org-a";

    expect(currentRequestOrganization()).toBe("org-a");
  });

  it("uses the function's organization when the readers give undefined", async () => {
    await expect(
      runInRequestOrganization(ORG_A, async () => currentRequestOrganization()),
    ).resolves.toBe("org-a");
  });

  it("puts a query under the request rules without a wrapped function", async () => {
    readerValues.second = "org-a";
    const query = vi.fn(async () => "rows");

    await expect(invoicesOf("org-a")).resolves.toBe("rows");
    await expect(memberByUser(query)).rejects.toMatchObject({
      name: "TenantScopeError",
      message: MEMBER_REFUSED,
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("is not asked inside an exit", async () => {
    readerValues.first = "org-a";

    const seen = await withoutTenantScope("compare", async () => [
      currentRequestOrganization(),
      await memberByUser(),
    ]);

    expect(seen).toEqual([undefined, "rows"]);
  });

  it("loses to the function's organization entered through an exit", async () => {
    readerValues.first = "org-a";

    const seen = await withoutTenantScope("another organization", () =>
      runInRequestOrganization(ORG_B, async () => currentRequestOrganization()),
    );

    expect(seen).toBe("org-b");
  });
});

describe("withoutTenantScope inside a request scope", () => {
  it("lets a query and raw SQL run and puts the scope back after it", async () => {
    const afterExit = vi.fn(async () => "rows");

    await runInRequestOrganization(ORG_A, async () => {
      await withoutTenantScope("compare", async () => {
        expect(currentRequestOrganization()).toBeUndefined();
        await expect(memberByUser()).resolves.toBe("rows");
        await expect(
          guardRawQuery("$queryRaw", ["SELECT 1"], async () => "raw"),
        ).resolves.toBe("raw");
      });

      expect(currentRequestOrganization()).toBe("org-a");
      await expect(memberByUser(afterExit)).rejects.toMatchObject({
        name: "TenantScopeError",
        message: MEMBER_REFUSED,
      });
    });

    expect(afterExit).not.toHaveBeenCalled();
  });

  it("puts the scope back after its function throws", async () => {
    await runInRequestOrganization(ORG_A, async () => {
      await expect(
        withoutTenantScope("compare", async () => {
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");

      await expect(memberByUser()).rejects.toMatchObject({
        name: "TenantScopeError",
        message: MEMBER_REFUSED,
      });
    });
  });

  it("ends for a scope of another organization and goes on after it", async () => {
    await runInRequestOrganization(ORG_A, () =>
      withoutTenantScope("event of another organization", async () => {
        await runInRequestOrganization(ORG_B, async () => {
          expect(currentRequestOrganization()).toBe("org-b");
          await expect(invoicesOf("org-b")).resolves.toBe("rows");
          await expect(invoicesOf("org-a")).rejects.toMatchObject({
            name: "TenantScopeError",
            model: "Invoice",
            operation: "findMany",
          });
          await expect(memberByUser()).rejects.toMatchObject({
            name: "TenantScopeError",
            message: MEMBER_REFUSED,
          });
          await expect(
            runInRequestOrganization(ORG_A, async () => "x"),
          ).rejects.toThrow(new Error(SWITCH_REFUSED));
        });

        expect(currentRequestOrganization()).toBeUndefined();
        await expect(memberByUser()).resolves.toBe("rows");
      }),
    );
  });

  it("ends for a scope of the same organization", async () => {
    await expect(
      withoutTenantScope("compare", () =>
        runInRequestOrganization(ORG_A, () => memberByUser()),
      ),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message: MEMBER_REFUSED,
    });
  });

  it("can be opened again inside a scope entered from an exit", async () => {
    await expect(
      withoutTenantScope("outer", () =>
        runInRequestOrganization(ORG_B, () =>
          withoutTenantScope("inner", () => memberByUser()),
        ),
      ),
    ).resolves.toBe("rows");
  });
});

describe("raw SQL in a request scope", () => {
  const cases = [
    [
      "$queryRaw",
      "$queryRaw is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.",
    ],
    [
      "$executeRaw",
      "$executeRaw is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.",
    ],
    [
      "$queryRawUnsafe",
      "$queryRawUnsafe is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.",
    ],
    [
      "$executeRawUnsafe",
      "$executeRawUnsafe is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.",
    ],
    [
      "$queryRawTyped",
      "$queryRawTyped is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.",
    ],
  ] as const;

  it.each(cases)("refuses %s", async (operation, message) => {
    const query = vi.fn(async () => "raw");

    const failure = await runInRequestOrganization(ORG_A, () =>
      hooksOf(tenantScopeExtension)[operation]({
        operation,
        args: ["SELECT 1"],
        query,
      }),
    ).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      name: "TenantScopeError",
      model: "$raw",
      operation,
      message,
    });
    expect(query).not.toHaveBeenCalled();
  });

  it.each(cases)("runs %s without a scope", async (operation) => {
    const args = ["SELECT 1"];
    const query = vi.fn<(args: unknown) => Promise<string>>(async () => "raw");

    await expect(
      hooksOf(tenantScopeExtension)[operation]({ operation, args, query }),
    ).resolves.toBe("raw");
    expect(query.mock.calls).toEqual([[["SELECT 1"]]]);
    expect(query.mock.calls[0]?.[0]).toBe(args);
  });

  it("runs $queryRawTyped inside an exit", async () => {
    const args = { sql: "SELECT 1", values: [] };
    const query = vi.fn<(args: unknown) => Promise<string>>(async () => "raw");

    await expect(
      runInRequestOrganization(ORG_A, () =>
        withoutTenantScope("typed report", () =>
          hooksOf(tenantScopeExtension).$queryRawTyped({
            operation: "$queryRawTyped",
            args,
            query,
          }),
        ),
      ),
    ).resolves.toBe("raw");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]).toBe(args);
  });

  it.each([
    ["the app client", tenantScopeExtension],
    ["the better-auth client", authTenantScopeExtension],
  ])(
    "refuses $queryRawTyped in a job through %s",
    async (_label, extension) => {
      const query = vi.fn(async () => "raw");

      const failure = await runInOrganizationScope("org-a", () =>
        hooksOf(extension).$queryRawTyped({
          operation: "$queryRawTyped",
          args: { sql: "SELECT 1", values: [] },
          query,
        }),
      ).catch((error: unknown) => error);

      expect(failure).toMatchObject({
        name: "TenantScopeError",
        model: "$raw",
        operation: "$queryRawTyped",
        message: "$queryRawTyped is not allowed in an organization job",
      });
      expect(query).not.toHaveBeenCalled();
    },
  );
});

describe("a job scope next to a request scope", () => {
  const nestings: [string, (fn: () => Promise<unknown>) => Promise<unknown>][] =
    [
      ["in a job", (fn) => runInOrganizationScope("org-a", fn)],
      [
        "in a request inside a job",
        (fn) =>
          runInOrganizationScope("org-a", () =>
            runInRequestOrganization(ORG_A, fn),
          ),
      ],
      [
        "in a job inside a request",
        (fn) =>
          runInRequestOrganization(ORG_A, () =>
            runInOrganizationScope("org-a", fn),
          ),
      ],
    ];

  it.each(nestings)("keeps the job rules %s", async (_label, enter) => {
    await expect(
      enter(() =>
        askThrough(tenantScopeExtension, "Invoice", "findMany", {
          where: { organizationId: "org-a" },
          include: { customer: true },
        }),
      ),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message: "invoice.findMany outside job organization",
    });
    await expect(enter(updateUser)).rejects.toMatchObject({
      name: "TenantScopeError",
      message: "user.update outside job organization",
    });
    await expect(
      enter(() => withoutTenantScope("compare", async () => "x")),
    ).rejects.toThrow(
      new Error("withoutTenantScope is not allowed in an organization job"),
    );
    await expect(
      enter(() => guardRawQuery("$queryRaw", ["SELECT 1"], async () => "raw")),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message: "$queryRaw is not allowed in an organization job",
    });
  });
});

describe("a job of another organization inside a request scope", () => {
  it("follows the job rules of its organization", async () => {
    const refusedQuery = vi.fn(async () => "rows");

    await runInRequestOrganization(ORG_A, () =>
      runInOrganizationScope("org-b", async () => {
        expect(currentOrganizationScope()).toBe("org-b");
        await expect(invoicesOf("org-b")).resolves.toBe("rows");
        await expect(invoicesOf("org-a", refusedQuery)).rejects.toMatchObject({
          name: "TenantScopeError",
          message: "invoice.findMany outside job organization",
        });
        await expect(updateUser()).rejects.toMatchObject({
          name: "TenantScopeError",
          message: "user.update outside job organization",
        });
        await expect(
          guardRawQuery("$queryRaw", ["SELECT 1"], refusedQuery),
        ).rejects.toMatchObject({
          name: "TenantScopeError",
          message: "$queryRaw is not allowed in an organization job",
        });
        await expect(
          withoutTenantScope("compare", async () => "x"),
        ).rejects.toThrow(
          new Error("withoutTenantScope is not allowed in an organization job"),
        );
      }),
    );

    expect(refusedQuery).not.toHaveBeenCalled();
  });

  it.each([
    ["ends", async () => "done"],
    [
      "throws",
      async () => {
        throw new Error("boom");
      },
    ],
  ])("gives the request scope back after it %s", async (_label, job) => {
    const refusedQuery = vi.fn(async () => "rows");

    await runInRequestOrganization(ORG_A, async () => {
      await runInOrganizationScope<string>("org-b", job).catch(() => undefined);

      expect(currentOrganizationScope()).toBeUndefined();
      expect(currentRequestOrganization()).toBe("org-a");
      await expect(invoicesOf("org-a")).resolves.toBe("rows");
      await expect(invoicesOf("org-b", refusedQuery)).rejects.toMatchObject({
        name: "TenantScopeError",
        message:
          "invoice.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
      });
      await expect(updateUser()).resolves.toBe("rows");
    });

    expect(refusedQuery).not.toHaveBeenCalled();
  });
});

describe("a request scope inside a job that a request of another organization started", () => {
  it.each([
    ["ends", async () => "done", "done"],
    [
      "throws",
      async () => {
        throw new Error("boom");
      },
      "failed: boom",
    ],
  ])(
    "runs for the job's organization and restores the scopes after it %s",
    async (_label, finish, expected) => {
      const refusedQuery = vi.fn(async () => "rows");
      const scopes = () => [
        currentOrganizationScope(),
        currentRequestOrganization(),
      ];

      await runInRequestOrganization(ORG_A, async () => {
        await runInOrganizationScope("org-b", async () => {
          const result = await runInRequestOrganization<string>(
            ORG_B,
            async () => {
              expect(scopes()).toEqual(["org-b", "org-b"]);
              await expect(invoicesOf("org-b")).resolves.toBe("rows");
              await expect(
                invoicesOf("org-a", refusedQuery),
              ).rejects.toMatchObject({
                name: "TenantScopeError",
                message: "invoice.findMany outside job organization",
              });
              return finish();
            },
          ).catch((error: Error) => `failed: ${error.message}`);

          expect(result).toBe(expected);
          expect(scopes()).toEqual(["org-b", "org-a"]);
          await expect(invoicesOf("org-b")).resolves.toBe("rows");
        });

        expect(scopes()).toEqual([undefined, "org-a"]);
        await expect(invoicesOf("org-a")).resolves.toBe("rows");
        await expect(invoicesOf("org-b", refusedQuery)).rejects.toMatchObject({
          name: "TenantScopeError",
          message:
            "invoice.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
        });
      });

      expect(scopes()).toEqual([undefined, undefined]);
      expect(refusedQuery).not.toHaveBeenCalled();
    },
  );

  it("does not run for the organization of the outer request", async () => {
    const fn = vi.fn(async () => "x");

    await expect(
      runInRequestOrganization(ORG_A, () =>
        runInOrganizationScope("org-b", () =>
          runInRequestOrganization(ORG_A, fn),
        ),
      ),
    ).rejects.toThrow(new Error(SWITCH_REFUSED));
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("authTenantScopeExtension", () => {
  function askAuth(model: string, operation: string, args: unknown) {
    return askThrough(authTenantScopeExtension, model, operation, args);
  }

  it("ignores the request scope", async () => {
    await runInRequestOrganization(ORG_A, async () => {
      await expect(
        askAuth("Member", "findMany", { where: { userId: "u-1" } }),
      ).resolves.toBe("rows");
      await expect(
        askAuth("OrganizationModuleSetup", "findMany", {
          where: { organizationId: "org-b" },
        }),
      ).resolves.toBe("rows");
      await expect(
        hooksOf(authTenantScopeExtension).$queryRaw?.({
          operation: "$queryRaw",
          args: ["SELECT 1"],
          query: async () => "raw",
        }),
      ).resolves.toBe("raw");
    });
  });

  it("keeps today's check in a request scope", async () => {
    await expect(
      runInRequestOrganization(ORG_A, () =>
        askAuth("OrganizationModuleSetup", "findMany", {}),
      ),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message:
        "Query OrganizationModuleSetup.findMany has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
    });
  });

  it("keeps the job rules in a job", async () => {
    await runInOrganizationScope("org-a", async () => {
      await expect(
        askAuth("Member", "findMany", { where: { userId: "u-1" } }),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        message: "member.findMany outside job organization",
      });
      await expect(
        hooksOf(authTenantScopeExtension).$queryRaw?.({
          operation: "$queryRaw",
          args: ["SELECT 1"],
          query: async () => "raw",
        }),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        message: "$queryRaw is not allowed in an organization job",
      });
    });
  });
});

describe("the dev console record of a refusal in a request scope", () => {
  it("names the request rule that refused the query", async () => {
    const recorded: unknown[] = [];
    installDevtoolsSink(
      { record: (kind, data) => void recorded.push({ kind, data }) },
      vi.fn(),
    );

    await runInRequestOrganization(ORG_A, async () => {
      await memberByUser().catch(() => undefined);
      await guardRawQuery("$queryRaw", [], async () => []).catch(
        () => undefined,
      );
    });

    expect(recorded).toEqual([
      {
        kind: "tenant-scope",
        data: {
          model: "Member",
          operation: "findMany",
          outcome: "refused",
          reason: "outside-request-organization",
        },
      },
      {
        kind: "tenant-scope",
        data: {
          model: "$raw",
          operation: "$queryRaw",
          outcome: "refused",
          reason: "raw-query-in-request",
        },
      },
    ]);
  });
});
