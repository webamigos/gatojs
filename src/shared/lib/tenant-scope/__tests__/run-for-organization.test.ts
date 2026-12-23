import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import {
  runForOrganization,
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { currentOrganizationScope } from "../organization-scope";
import {
  currentRequestOrganization,
  registerRequestOrganizationReader,
} from "../request-organization";
import { currentTenantScopeBypass } from "../tenant-scope-bypass";
import { tenantScopeExtension } from "../tenant-scope-extension";
import { hooksOf } from "./extension-hooks.fixture";

const REASON = "test: the event belongs to its organization";
const ORG_A = { organizationId: "org-a" };
const REFUSED_IN_REQUEST = {
  name: "TenantScopeError",
  model: "Invoice",
  operation: "findMany",
  message:
    "invoice.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
};
const REFUSED_WITHOUT_FILTER = {
  name: "TenantScopeError",
  model: "AuditLog",
  operation: "findMany",
};

function ask(
  model: string,
  where: unknown,
  query: (args: unknown) => Promise<unknown>,
) {
  return hooksOf(tenantScopeExtension).$allModels.$allOperations({
    model,
    operation: "findMany",
    args: { where },
    query,
  });
}

function invoicesOf(
  organizationId: string,
  query: (args: unknown) => Promise<unknown> = async () => "rows",
) {
  return ask("Invoice", { organizationId }, query);
}

const reader: { organizationId?: string } = {};
registerRequestOrganizationReader(() => reader.organizationId);

afterEach(() => {
  reader.organizationId = undefined;
});

describe("runForOrganization inside the request scope of another organization", () => {
  it("passes a query on its organization and refuses one on the caller's", async () => {
    const refused = vi.fn(async () => "rows");

    await runInRequestOrganization(ORG_A, () =>
      runForOrganization("org-b", REASON, async () => {
        await expect(invoicesOf("org-b")).resolves.toBe("rows");
        await expect(invoicesOf("org-a", refused)).rejects.toMatchObject(
          REFUSED_IN_REQUEST,
        );
      }),
    );

    expect(refused).not.toHaveBeenCalled();
  });

  it("gives the scope back to the caller after fn", async () => {
    await runInRequestOrganization(ORG_A, async () => {
      await runForOrganization("org-b", REASON, async () => "done");

      expect(currentRequestOrganization()).toBe("org-a");
      await expect(invoicesOf("org-a")).resolves.toBe("rows");
      await expect(invoicesOf("org-b")).rejects.toMatchObject(
        REFUSED_IN_REQUEST,
      );
    });
  });

  it("gives the scope back to the caller after fn throws", async () => {
    await runInRequestOrganization(ORG_A, async () => {
      await expect(
        runForOrganization("org-b", REASON, async () => {
          throw new Error("boom");
        }),
      ).rejects.toThrow(new Error("boom"));

      expect(currentRequestOrganization()).toBe("org-a");
      await expect(invoicesOf("org-b")).rejects.toMatchObject(
        REFUSED_IN_REQUEST,
      );
    });
  });

  it("switches the organization that a registered reader gives", async () => {
    reader.organizationId = "org-a";

    const inside = await runForOrganization("org-b", REASON, async () =>
      currentRequestOrganization(),
    );

    expect(inside).toBe("org-b");
    expect(currentRequestOrganization()).toBe("org-a");
  });

  it("keeps two calls that run at the same time apart", async () => {
    const readTwice = async () => {
      const before = currentRequestOrganization();
      await new Promise((resolve) => setTimeout(resolve, 2));
      return [before, currentRequestOrganization()];
    };

    const seen = await runInRequestOrganization(ORG_A, () =>
      Promise.all([
        runForOrganization("org-b", REASON, readTwice),
        runForOrganization("org-c", REASON, readTwice),
      ]),
    );

    expect(seen).toEqual([
      ["org-b", "org-b"],
      ["org-c", "org-c"],
    ]);
  });
});

describe("runForOrganization outside a request scope", () => {
  it("passes a query on its organization, refuses another and leaves no scope", async () => {
    await runForOrganization("org-b", REASON, async () => {
      expect(currentRequestOrganization()).toBe("org-b");
      await expect(invoicesOf("org-b")).resolves.toBe("rows");
      await expect(invoicesOf("org-a")).rejects.toMatchObject(
        REFUSED_IN_REQUEST,
      );
    });

    expect(currentRequestOrganization()).toBeUndefined();
    await expect(invoicesOf("org-a")).resolves.toBe("rows");
  });

  it("leaves no scope after fn throws", async () => {
    await expect(
      runForOrganization("org-b", REASON, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow(new Error("boom"));

    expect(currentRequestOrganization()).toBeUndefined();
  });
});

describe("runForOrganization inside an exit", () => {
  it("turns the guard on for fn and gives the exit back afterwards", async () => {
    await withoutTenantScope("test: outer exit", async () => {
      await runForOrganization("org-b", REASON, async () => {
        expect(currentTenantScopeBypass()).toBeUndefined();
        await expect(invoicesOf("org-a")).rejects.toMatchObject(
          REFUSED_IN_REQUEST,
        );
        await expect(
          ask("AuditLog", {}, async () => "rows"),
        ).rejects.toMatchObject(REFUSED_WITHOUT_FILTER);
      });

      expect(currentTenantScopeBypass()).toEqual({
        reason: "test: outer exit",
      });
      await expect(ask("AuditLog", {}, async () => "rows")).resolves.toBe(
        "rows",
      );
    });
  });
});

describe("the result of runForOrganization", () => {
  it.each([["done"], [0], [null], [undefined]])(
    "is what fn returns: %j",
    async (value) => {
      await expect(
        runForOrganization("org-b", REASON, async () => value),
      ).resolves.toBe(value);
    },
  );

  it("is the same error that fn rejects with", async () => {
    const boom = new Error("boom");

    await expect(
      runForOrganization("org-b", REASON, () => Promise.reject(boom)),
    ).rejects.toBe(boom);
  });

  it("runs fn once", async () => {
    const fn = vi.fn(async () => "done");

    await runForOrganization("org-b", REASON, fn);

    expect(fn).toHaveBeenCalledTimes(1);
  });

  it.each(["", " ", "\t\n"])(
    "is a rejection without a call of fn for the blank id %j",
    async (organizationId) => {
      const fn = vi.fn(async () => "done");

      await expect(
        runForOrganization(organizationId, REASON, fn),
      ).rejects.toThrow("needs an organization id");
      expect(fn).not.toHaveBeenCalled();
    },
  );
});

describe("runForOrganization inside an organization job", () => {
  it("passes work for the organization of the job", async () => {
    const result = await runInOrganizationScope("org-a", () =>
      runForOrganization("org-a", REASON, async () => [
        currentOrganizationScope(),
        await invoicesOf("org-a"),
      ]),
    );

    expect(result).toEqual(["org-a", "rows"]);
  });

  it("refuses work for another organization with a TenantScopeError", async () => {
    const query = vi.fn(async () => "rows");

    await runInOrganizationScope("org-a", async () => {
      await expect(
        runForOrganization("org-b", REASON, () => invoicesOf("org-b", query)),
      ).rejects.toMatchObject({ name: "TenantScopeError" });
      expect(currentOrganizationScope()).toBe("org-a");
    });

    expect(query).not.toHaveBeenCalled();
  });
});
