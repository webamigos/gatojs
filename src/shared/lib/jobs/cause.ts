import { AsyncLocalStorage } from "node:async_hooks";

export type JobCause = "jobs.failed";

const JOBS_CAUSE_KEY = Symbol.for("gatojs.jobs-cause");

type GlobalWithCauseStore = typeof globalThis & { [key: symbol]: unknown };

// WHY: the production server bundles this module into several chunks, so every copy must read
// the cause from one store on globalThis, like the organization-scope store.
function sharedCauseStorage(): AsyncLocalStorage<JobCause> {
  const globalStore = globalThis as GlobalWithCauseStore;
  const existing = globalStore[JOBS_CAUSE_KEY];
  if (existing instanceof AsyncLocalStorage) {
    return existing as AsyncLocalStorage<JobCause>;
  }
  const created = new AsyncLocalStorage<JobCause>();
  globalStore[JOBS_CAUSE_KEY] = created;
  return created;
}

export function runAsJobsFailedDelivery<T>(fn: () => T): T {
  return sharedCauseStorage().run("jobs.failed", fn);
}

export function currentJobCause(): JobCause | null {
  return sharedCauseStorage().getStore() ?? null;
}
