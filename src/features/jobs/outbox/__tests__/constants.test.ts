// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

import {
  isOutboxWriter,
  OUTBOX_CHANNEL,
  OUTBOX_MAX_ENVELOPE_BYTES,
} from "../insert";
import {
  LISTEN_RECONNECT_INITIAL_MS,
  LISTEN_RECONNECT_MAX_MS,
} from "../listen";
import { OUTBOX_PRUNE_BATCH_SIZE, OUTBOX_RETENTION_DAYS } from "../prune";
import {
  CLAIM_TRANSACTION_TIMEOUT_MS,
  DISPATCH_RETRY_BASE_MS,
  DISPATCH_RETRY_MAX_MS,
  dispatchRetryDelayMs,
  OUTBOX_MAX_DISPATCH_ATTEMPTS,
  RELAY_BATCH_SIZE,
  RELAY_TIME_BUDGET_MS,
} from "../relay";

describe("outbox constants of the spec", () => {
  it("notifies on gato_job_outbox", () => {
    expect(OUTBOX_CHANNEL).toBe("gato_job_outbox");
  });

  it("claims at most 100 rows per relay batch", () => {
    expect(RELAY_BATCH_SIZE).toBe(100);
  });

  it("keeps dispatched rows 7 days and prunes them 5000 at a time", () => {
    expect(OUTBOX_RETENTION_DAYS).toBe(7);
    expect(OUTBOX_PRUNE_BATCH_SIZE).toBe(5000);
  });
});

describe("outbox hardening constants", () => {
  it("gives the relay a 30 s time budget inside a 60 s claim transaction", () => {
    expect(RELAY_TIME_BUDGET_MS).toBe(30000);
    expect(CLAIM_TRANSACTION_TIMEOUT_MS).toBe(60000);
  });

  it("leaves room for one worst-case add (4 tries of 5 s) after the budget", () => {
    expect(RELAY_TIME_BUDGET_MS + 4 * 5000).toBeLessThan(
      CLAIM_TRANSACTION_TIMEOUT_MS,
    );
  });

  it("makes a row terminal after 10 dispatch attempts", () => {
    expect(OUTBOX_MAX_DISPATCH_ATTEMPTS).toBe(10);
  });

  it("retries from 5 s up to 300 s", () => {
    expect(DISPATCH_RETRY_BASE_MS).toBe(5000);
    expect(DISPATCH_RETRY_MAX_MS).toBe(300000);
  });

  it("caps a stored envelope at 65536 bytes", () => {
    expect(OUTBOX_MAX_ENVELOPE_BYTES).toBe(65536);
  });

  it("reconnects LISTEN after 1 s, backing off to at most 30 s", () => {
    expect(LISTEN_RECONNECT_INITIAL_MS).toBe(1000);
    expect(LISTEN_RECONNECT_MAX_MS).toBe(30000);
  });
});

describe("dispatchRetryDelayMs", () => {
  it.each([
    [0, 5000],
    [1, 10000],
    [2, 20000],
    [3, 40000],
    [4, 80000],
    [5, 160000],
    [6, 300000],
    [7, 300000],
    [9, 300000],
  ])("waits %i previous attempts → %i ms", (previousAttempts, expected) => {
    expect(dispatchRetryDelayMs(previousAttempts)).toBe(expected);
  });

  test.prop([fc.integer({ min: 6, max: 1000 })])(
    "never waits more than 300 s however many attempts came before",
    (previousAttempts) => {
      expect(dispatchRetryDelayMs(previousAttempts)).toBe(300000);
    },
  );

  test.prop([fc.integer({ min: 0, max: 1000 })])(
    "always waits at least 5 s and at most 300 s",
    (previousAttempts) => {
      const delay = dispatchRetryDelayMs(previousAttempts);
      expect(delay).toBeGreaterThanOrEqual(5000);
      expect(delay).toBeLessThanOrEqual(300000);
    },
  );
});

describe("isOutboxWriter", () => {
  it.each([
    ["an empty object", {}],
    ["null", null],
    ["undefined", undefined],
    ["a string", "tx"],
    ["a number", 1],
    ["an object without $executeRaw", { jobOutbox: {} }],
    [
      "an object without jobOutbox",
      { $executeRaw: (): undefined => undefined },
    ],
    [
      "a jobOutbox delegate without $executeRaw",
      { jobOutbox: { createManyAndReturn: (): undefined => undefined } },
    ],
    [
      "$executeRaw with an empty jobOutbox",
      { $executeRaw: (): undefined => undefined, jobOutbox: {} },
    ],
  ])("rejects %s", (_label, value) => {
    expect(isOutboxWriter(value)).toBe(false);
  });

  it("rejects a function even when it carries the writer's members", () => {
    expect(
      isOutboxWriter(
        Object.assign(() => undefined, {
          $executeRaw: (): undefined => undefined,
          jobOutbox: { createManyAndReturn: (): undefined => undefined },
        }),
      ),
    ).toBe(false);
  });
});
