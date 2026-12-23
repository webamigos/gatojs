// @vitest-environment node
import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hooksOf } from "./extension-hooks.fixture";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

const STORE_KEY = Symbol.for("gatojs.request-organization");
const READERS_KEY = Symbol.for("gatojs.request-organization.readers");
const BYPASS_KEY = Symbol.for("gatojs.tenant-scope.bypass");

const ORG_A = { organizationId: "org-a" };

async function loadModuleCopy() {
  vi.resetModules();
  const request = await import("../request-organization");
  const extension = await import("../tenant-scope-extension");
  return { ...request, ...extension };
}

type ModuleCopy = Awaited<ReturnType<typeof loadModuleCopy>>;

function memberByUser(copy: ModuleCopy, query: () => Promise<unknown>) {
  return hooksOf(copy.tenantScopeExtension).$allModels.$allOperations({
    model: "Member",
    operation: "findMany",
    args: { where: { userId: "u-1" } },
    query,
  });
}

function clearSharedStores() {
  Reflect.deleteProperty(globalThis, STORE_KEY);
  Reflect.deleteProperty(globalThis, READERS_KEY);
  Reflect.deleteProperty(globalThis, BYPASS_KEY);
}

let copyA: ModuleCopy;
let copyB: ModuleCopy;

beforeEach(async () => {
  clearSharedStores();
  copyA = await loadModuleCopy();
  copyB = await loadModuleCopy();
});

afterEach(() => {
  clearSharedStores();
  vi.resetModules();
});

describe("the request scope with several module copies in one process", () => {
  it("the copies are separate module instances", () => {
    expect(copyA.runInRequestOrganization).not.toBe(
      copyB.runInRequestOrganization,
    );
    expect(copyA.tenantScopeExtension).not.toBe(copyB.tenantScopeExtension);
  });

  it("is undefined without a reader and without a function", () => {
    expect(copyA.currentRequestOrganization()).toBeUndefined();
  });

  it("set through copy A is seen by copy B and its guard", async () => {
    const query = vi.fn(async () => "rows");

    await copyA.runInRequestOrganization(ORG_A, async () => {
      expect(copyB.currentRequestOrganization()).toBe("org-a");
      await expect(memberByUser(copyB, query)).rejects.toMatchObject({
        name: "TenantScopeError",
        message:
          "member.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
      });
    });

    expect(query).not.toHaveBeenCalled();
    expect(Reflect.get(globalThis, STORE_KEY)).toBeInstanceOf(
      AsyncLocalStorage,
    );
  });

  it("set through copy A cannot be switched through copy B", async () => {
    await expect(
      copyA.runInRequestOrganization(ORG_A, () =>
        copyB.runInRequestOrganization(
          { organizationId: "org-b" },
          async () => "x",
        ),
      ),
    ).rejects.toThrow(
      new Error(
        "runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.",
      ),
    );
  });

  it("is left through copy B's exit for copy A's guard", async () => {
    await expect(
      copyA.runInRequestOrganization(ORG_A, () =>
        copyB.withoutTenantScope("compare", () =>
          memberByUser(copyA, async () => "rows"),
        ),
      ),
    ).resolves.toBe("rows");
  });

  it("entered through copy A ends copy B's exit for its function", async () => {
    await expect(
      copyB.withoutTenantScope("compare", () =>
        copyA.runInRequestOrganization(ORG_A, () =>
          memberByUser(copyB, async () => "rows"),
        ),
      ),
    ).rejects.toMatchObject({ name: "TenantScopeError" });
  });

  it("asks a reader that another copy left under the shared key", () => {
    Reflect.set(globalThis, READERS_KEY, new Set([() => "org-a"]));

    expect(copyA.currentRequestOrganization()).toBe("org-a");
  });

  it("asks the readers of every copy", () => {
    copyA.registerRequestOrganizationReader(() => undefined);
    copyB.registerRequestOrganizationReader(() => "org-a");

    expect(copyA.currentRequestOrganization()).toBe("org-a");
    expect(copyB.currentRequestOrganization()).toBe("org-a");
  });
});
