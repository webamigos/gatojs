// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { runInOrganizationScope } from "../organization-scope";
import { TenantScopeError } from "../tenant-scope";
import {
  guardRawQuery,
  guardTenantQuery,
  withoutTenantScope,
} from "../tenant-scope-extension";
import { SCOPE_DATA_MODEL } from "./scope-data-model.fixture";

interface Recorded {
  kind: string;
  data: unknown;
}

const recorded: Recorded[] = [];
const onSinkError = vi.fn<(kind: string) => void>();
const isScoped = (model: string) => model === "AuditLog";

function installCapturingSink(): void {
  installDevtoolsSink(
    {
      record: (kind, data) => {
        recorded.push({ kind, data });
      },
    },
    onSinkError,
  );
}

function installThrowingSink(): void {
  installDevtoolsSink(
    {
      record: () => {
        throw new Error("sink down");
      },
    },
    onSinkError,
  );
}

function auditQuery(
  query: (args: unknown) => Promise<unknown>,
  args: unknown = {},
  model = "AuditLog",
) {
  return guardTenantQuery(
    { model, operation: "findMany", args, query },
    isScoped,
    undefined,
    SCOPE_DATA_MODEL,
  );
}

beforeEach(() => {
  removeDevtoolsSink();
  recorded.length = 0;
  onSinkError.mockReset();
  mockLogger.debug.mockReset();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("tenant-scope probe: refusals", () => {
  it("a query without an organization filter is recorded as refused, never runs and still throws", async () => {
    installCapturingSink();
    const query = vi.fn(async () => []);

    const failure = await auditQuery(query).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
    expect(recorded).toEqual([
      {
        kind: "tenant-scope",
        data: {
          model: "AuditLog",
          operation: "findMany",
          outcome: "refused",
          reason: null,
        },
      },
    ]);
  });

  it("a job query outside the job organization is recorded with the job-scope reason and still throws", async () => {
    installCapturingSink();
    const query = vi.fn(async () => []);

    const failure = await runInOrganizationScope("org-a", () =>
      auditQuery(query, { where: { organizationId: "org-b" } }),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
    expect(recorded).toEqual([
      {
        kind: "tenant-scope",
        data: {
          model: "AuditLog",
          operation: "findMany",
          outcome: "refused",
          reason: "outside-job-organization",
        },
      },
    ]);
  });

  it("a raw query inside a job is recorded as refused with the raw-query reason", async () => {
    installCapturingSink();
    const query = vi.fn(async () => []);

    const failure = await runInOrganizationScope("org-a", () =>
      guardRawQuery("$queryRaw", [], query),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
    expect(recorded).toEqual([
      {
        kind: "tenant-scope",
        data: {
          model: "$raw",
          operation: "$queryRaw",
          outcome: "refused",
          reason: "raw-query-in-job",
        },
      },
    ]);
  });
});

describe("tenant-scope probe: bypass", () => {
  it("an unfiltered query inside withoutTenantScope is recorded as a bypass with the reason and runs", async () => {
    installCapturingSink();
    const query = vi.fn(async () => ["row"]);

    const result = await withoutTenantScope("report", () => auditQuery(query));

    expect(result).toEqual(["row"]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(recorded).toEqual([
      {
        kind: "tenant-scope",
        data: {
          model: "AuditLog",
          operation: "findMany",
          outcome: "bypass",
          reason: "report",
        },
      },
    ]);
  });

  it("the bypass still logs the debug line", async () => {
    installCapturingSink();

    await withoutTenantScope("report", () => auditQuery(async () => ["row"]));

    expect(mockLogger.debug).toHaveBeenCalledWith(
      "Query without organization filter inside withoutTenantScope",
      { model: "AuditLog", operation: "findMany", reason: "report" },
    );
  });
});

describe("tenant-scope probe: nothing to report", () => {
  it("a query with an organization filter records nothing", async () => {
    installCapturingSink();

    const result = await auditQuery(async () => ["row"], {
      where: { organizationId: "org-a" },
    });

    expect(result).toEqual(["row"]);
    expect(recorded).toEqual([]);
  });

  it("a filtered query inside withoutTenantScope records no bypass", async () => {
    installCapturingSink();

    await withoutTenantScope("report", () =>
      auditQuery(async () => ["row"], { where: { organizationId: "org-a" } }),
    );

    expect(recorded).toEqual([]);
  });

  it("a query on a model that is not tenant-scoped records nothing", async () => {
    installCapturingSink();

    const result = await auditQuery(async () => ["row"], {}, "Session");

    expect(result).toEqual(["row"]);
    expect(recorded).toEqual([]);
  });

  it("a job query inside the job organization records nothing", async () => {
    installCapturingSink();

    const result = await runInOrganizationScope("org-a", () =>
      auditQuery(async () => ["row"], { where: { organizationId: "org-a" } }),
    );

    expect(result).toEqual(["row"]);
    expect(recorded).toEqual([]);
  });

  it("a raw query outside a job records nothing", async () => {
    installCapturingSink();

    const result = await guardRawQuery("$queryRaw", [], async () => ["row"]);

    expect(result).toEqual(["row"]);
    expect(recorded).toEqual([]);
  });

  it("without a sink a refusal still throws and a bypass still runs", async () => {
    const refusal = await auditQuery(async () => []).catch(
      (error: unknown) => error,
    );
    const bypass = await withoutTenantScope("report", () =>
      auditQuery(async () => ["row"]),
    );

    expect(refusal).toBeInstanceOf(TenantScopeError);
    expect(bypass).toEqual(["row"]);
  });
});

describe("tenant-scope probe: a failing sink", () => {
  it("a refusal still throws TenantScopeError, not the sink error, and the failure is reported once", async () => {
    installThrowingSink();

    const first = await auditQuery(async () => []).catch(
      (error: unknown) => error,
    );
    const second = await auditQuery(async () => []).catch(
      (error: unknown) => error,
    );

    expect(first).toBeInstanceOf(TenantScopeError);
    expect(second).toBeInstanceOf(TenantScopeError);
    expect(onSinkError).toHaveBeenCalledTimes(1);
    expect(onSinkError).toHaveBeenCalledWith("tenant-scope");
  });

  it("a bypass still runs the query when the sink throws", async () => {
    installThrowingSink();

    const result = await withoutTenantScope("report", () =>
      auditQuery(async () => ["row"]),
    );

    expect(result).toEqual(["row"]);
    expect(onSinkError).toHaveBeenCalledWith("tenant-scope");
  });
});
