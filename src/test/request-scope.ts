import { AsyncLocalStorage } from "node:async_hooks";

type Outcome =
  { thrown: false; value: unknown } | { thrown: true; error: unknown };

interface MemoEntry {
  args: readonly unknown[];
  outcome: Outcome;
}

interface RequestScope {
  memo: Map<object, MemoEntry[]>;
  headers: Headers | undefined;
}

const requestStore = new AsyncLocalStorage<RequestScope>();

export function withRequest<T>(
  run: () => T | Promise<T>,
  headers?: Headers,
): Promise<T> {
  return requestStore.run({ memo: new Map(), headers }, async () => run());
}

export function currentRequestHeaders(): Headers | undefined {
  return requestStore.getStore()?.headers;
}

export function isInsideRequest(): boolean {
  return requestStore.getStore() !== undefined;
}

function sameArguments(
  left: readonly unknown[],
  right: readonly unknown[],
): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => Object.is(value, right[index]))
  );
}

function replay(outcome: Outcome): unknown {
  if (outcome.thrown) {
    throw outcome.error;
  }
  return outcome.value;
}

export function requestScopedCache<Args extends unknown[], Result>(
  compute: (...args: Args) => Result,
): (...args: Args) => Result {
  const cacheKey = {};
  return (...args: Args): Result => {
    const scope = requestStore.getStore();
    if (scope === undefined) {
      return compute(...args);
    }
    const entries = scope.memo.get(cacheKey) ?? [];
    scope.memo.set(cacheKey, entries);
    const hit = entries.find((entry) => sameArguments(entry.args, args));
    if (hit !== undefined) {
      return replay(hit.outcome) as Result;
    }
    try {
      const value = compute(...args);
      entries.push({ args: [...args], outcome: { thrown: false, value } });
      return value;
    } catch (error) {
      entries.push({ args: [...args], outcome: { thrown: true, error } });
      throw error;
    }
  };
}

export function reactWithRequestScope<Module extends object>(
  actual: Module,
): Module {
  const defaultExport = (actual as { default?: object }).default;
  return {
    ...actual,
    cache: requestScopedCache,
    default: { ...defaultExport, cache: requestScopedCache },
  };
}
