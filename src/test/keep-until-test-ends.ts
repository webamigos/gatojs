import { onTestFinished } from "vitest";

const kept = new Set<unknown>();

// WHY: request.signal follows the signal of the caller through a weak reference, so a request that is
// garbage collected never aborts. A server holds the request and the response; a test has to as well.
export function keepUntilTestEnds<T>(value: T): T {
  kept.add(value);
  onTestFinished(() => {
    kept.delete(value);
  });
  return value;
}
