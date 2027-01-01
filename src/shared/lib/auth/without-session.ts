import { AsyncLocalStorage } from "node:async_hooks";

const WITHOUT_SESSION_KEY = Symbol.for("gatojs.without-session");

type GlobalWithStore = typeof globalThis & { [key: symbol]: unknown };

// WHY: the production server bundles this module into several chunks, so every copy must share
// one store, like the principal of a request.
function sharedStorage(): AsyncLocalStorage<true> {
  const globalStore = globalThis as GlobalWithStore;
  const existing = globalStore[WITHOUT_SESSION_KEY];
  if (existing instanceof AsyncLocalStorage) {
    return existing as AsyncLocalStorage<true>;
  }
  const created = new AsyncLocalStorage<true>();
  globalStore[WITHOUT_SESSION_KEY] = created;
  return created;
}

const storage = sharedStorage();

export class NoSessionHereError extends Error {
  constructor() {
    super(
      "There is no session here: the code answers a visitor without an account. Take the organization from the link",
    );
    this.name = "NoSessionHereError";
  }
}

export function runWithoutSession<T>(fn: () => Promise<T>): Promise<T> {
  return storage.run(true, fn);
}

export function assertSessionAllowed(): void {
  if (storage.getStore() === true) {
    throw new NoSessionHereError();
  }
}
