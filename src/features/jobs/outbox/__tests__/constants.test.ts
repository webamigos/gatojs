// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

import { isOutboxWriter, OUTBOX_CHANNEL } from "../insert";
import { OUTBOX_PRUNE_BATCH_SIZE, OUTBOX_RETENTION_DAYS } from "../prune";
import { RELAY_BATCH_SIZE } from "../relay";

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
