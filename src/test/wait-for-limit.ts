import { vi } from "vitest";

const WAIT_LIMIT_MS = 10_000;

const waitFor = vi.waitFor;

// WHY: Vitest has no setting for the limit of vi.waitFor, and its one second is too short for a file,
// a socket or a database on a busy machine. Below the 15 s of a test, so the wait reports its own error.
vi.waitFor = (callback, options) =>
  waitFor(
    callback,
    typeof options === "number"
      ? options
      : { ...options, timeout: options?.timeout ?? WAIT_LIMIT_MS },
  );
