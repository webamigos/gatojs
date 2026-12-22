import { AsyncLocalStorage } from "node:async_hooks";

interface TenantScopeBypass {
  reason: string;
}

type BypassStorage = AsyncLocalStorage<TenantScopeBypass | undefined>;

const BYPASS_STORE_KEY = Symbol.for("gatojs.tenant-scope.bypass");

type GlobalWithBypassStore = typeof globalThis & { [key: symbol]: unknown };

// WHY: the production server bundles this module into several chunks, and the Prisma client on
// globalThis runs the guard of the copy that created it, so every copy must share one bypass store.
function sharedBypassStorage(): BypassStorage {
  const globalStore = globalThis as GlobalWithBypassStore;
  const existing = globalStore[BYPASS_STORE_KEY];
  if (existing instanceof AsyncLocalStorage) {
    return existing as BypassStorage;
  }
  const created: BypassStorage = new AsyncLocalStorage();
  globalStore[BYPASS_STORE_KEY] = created;
  return created;
}

const bypassStorage = sharedBypassStorage();

export function currentTenantScopeBypass(): TenantScopeBypass | undefined {
  return bypassStorage.getStore();
}

// WHY: Prisma queries are lazy thenables; awaiting inside run() executes them within the bypass context.
export async function runInTenantScopeBypass<T>(
  reason: string,
  fn: () => Promise<T>,
): Promise<T> {
  return bypassStorage.run({ reason }, async () => await fn());
}

export async function runOutsideTenantScopeBypass<T>(
  fn: () => Promise<T>,
): Promise<T> {
  return bypassStorage.run(undefined, async () => await fn());
}
