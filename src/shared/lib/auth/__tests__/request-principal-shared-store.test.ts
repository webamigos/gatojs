// @vitest-environment node
import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestPrincipal } from "../request-principal";

const STORE_KEY = Symbol.for("gatojs.request-principal");

const BASIA: RequestPrincipal = {
  channel: "mcp",
  userId: "user-basia",
  organizationId: "org-a",
  accountRole: "user",
  credentialId: "client-1",
  scopes: ["mcp:read"],
  correlationId: "0190a000-0000-7000-8000-000000000001",
};

const ANNA: RequestPrincipal = {
  channel: "mcp",
  userId: "user-anna",
  organizationId: "org-b",
  accountRole: "superadmin",
  credentialId: "client-2",
  scopes: ["mcp:write"],
  correlationId: "0190a000-0000-7000-8000-000000000002",
};

async function loadModuleCopy() {
  vi.resetModules();
  return { ...(await import("../request-principal")) };
}

type ModuleCopy = Awaited<ReturnType<typeof loadModuleCopy>>;

let routeCopy: ModuleCopy;
let guardCopy: ModuleCopy;

beforeEach(async () => {
  Reflect.deleteProperty(globalThis, STORE_KEY);
  routeCopy = await loadModuleCopy();
  guardCopy = await loadModuleCopy();
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, STORE_KEY);
  vi.resetModules();
});

describe("two bundled copies of the request principal module", () => {
  it("are separate instances in this test", () => {
    expect(routeCopy.runWithRequestPrincipal).not.toBe(
      guardCopy.runWithRequestPrincipal,
    );
  });

  it("see one principal, in both directions and after an await", async () => {
    expect(
      routeCopy.runWithRequestPrincipal(BASIA, () =>
        guardCopy.currentRequestPrincipal(),
      ),
    ).toStrictEqual(BASIA);

    const seen = await guardCopy.runWithRequestPrincipal(ANNA, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return routeCopy.currentRequestPrincipal();
    });
    expect(seen).toStrictEqual(ANNA);
  });

  it("nest across the copies and end together", () => {
    const seen = routeCopy.runWithRequestPrincipal(BASIA, () => {
      const inner = guardCopy.runWithRequestPrincipal(ANNA, () =>
        routeCopy.currentRequestPrincipal(),
      );
      return { inner, outerAfter: guardCopy.currentRequestPrincipal() };
    });

    expect(seen).toStrictEqual({ inner: ANNA, outerAfter: BASIA });
    expect(routeCopy.currentRequestPrincipal()).toBeNull();
    expect(guardCopy.currentRequestPrincipal()).toBeNull();
  });

  it("join a store that an earlier copy registered under gatojs.request-principal", async () => {
    const registered = new AsyncLocalStorage<RequestPrincipal>();
    Reflect.set(globalThis, STORE_KEY, registered);
    const lateCopy = await loadModuleCopy();

    expect(
      registered.run(BASIA, () => lateCopy.currentRequestPrincipal()),
    ).toStrictEqual(BASIA);
    expect(Reflect.get(globalThis, STORE_KEY)).toBe(registered);
  });
});
