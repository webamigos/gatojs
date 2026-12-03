import { AsyncLocalStorage } from "node:async_hooks";

const JOB_SCOPE_KEY = Symbol.for("gatojs.jobs-job-scope");

type GlobalWithJobScopeStore = typeof globalThis & { [key: symbol]: unknown };

// WHY: the production server bundles this module into several chunks, so every copy must read
// the scope from one store on globalThis, like the cause and organization-scope stores.
function sharedJobScopeStorage(): AsyncLocalStorage<true> {
  const globalStore = globalThis as GlobalWithJobScopeStore;
  const existing = globalStore[JOB_SCOPE_KEY];
  if (existing instanceof AsyncLocalStorage) {
    return existing as AsyncLocalStorage<true>;
  }
  const created = new AsyncLocalStorage<true>();
  globalStore[JOB_SCOPE_KEY] = created;
  return created;
}

export function runInJobScope<T>(fn: () => T): T {
  return sharedJobScopeStorage().run(true, fn);
}

export function isInJobScope(): boolean {
  return sharedJobScopeStorage().getStore() === true;
}
