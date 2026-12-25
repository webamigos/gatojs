import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { CallRow } from "../call-record";
import { createRefusalMerger } from "../merge-refusals";
import { ORG_B, rowOf } from "./call-log.fixture";

const ANNA = "0190a000-0000-4000-8000-0000000000d1";
const BASIA = "0190a000-0000-4000-8000-0000000000d2";

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const START = Date.parse("2027-02-15T12:00:00.000Z");

function openMerger() {
  let time = START;
  let number = 0;
  const merger = createRefusalMerger(() => time);
  return {
    ...merger,
    goTo(ms: number) {
      time = START + ms;
    },
    refuse(overrides: Partial<CallRow> = {}) {
      number += 1;
      return merger.accept(
        rowOf(number, {
          status: 403,
          outcome: "denied",
          reason: "scope",
          createdAt: new Date(time),
          ...overrides,
        }),
      );
    },
  };
}

function countsOf(rows: readonly CallRow[]): number[] {
  return rows.map(({ count }) => count);
}

describe("equal refusals in one minute", () => {
  it("become one row at once and one row for the other 999 when the minute ends", () => {
    const merger = openMerger();
    const atOnce = Array.from({ length: 1000 }, (_, index) => {
      merger.goTo(index * 50);
      return merger.refuse();
    });

    expect(atOnce[0]?.count).toBe(1);
    expect(atOnce.slice(1).every((row) => row === null)).toBe(true);
    merger.goTo(59_999);
    expect(merger.due()).toEqual([]);
    merger.goTo(60_000);
    expect(countsOf(merger.due())).toEqual([999]);
    expect(merger.due()).toEqual([]);
  });

  it("give back the first refusal unchanged", () => {
    const first = rowOf(1, { status: 403, outcome: "denied", reason: "scope" });

    expect(createRefusalMerger(() => START).accept(first)).toEqual(
      rowOf(1, { status: 403, outcome: "denied", reason: "scope" }),
    );
  });

  it("give one row and no merged row for a single refusal", () => {
    const merger = openMerger();

    expect(merger.refuse()?.count).toBe(1);
    merger.goTo(60_000);
    expect(merger.due()).toEqual([]);
    expect(merger.drain()).toEqual([]);
  });

  it("merge into a row with a new id, the last time and correlation id, and no duration", () => {
    const merger = openMerger();
    merger.refuse({ correlationId: "0190a000-0000-7000-8000-0000000000e1" });
    merger.goTo(10_000);
    merger.refuse({ correlationId: "0190a000-0000-7000-8000-0000000000e2" });
    merger.goTo(20_000);
    merger.refuse({ correlationId: "0190a000-0000-7000-8000-0000000000e3" });
    merger.goTo(60_000);

    const [merged, ...others] = merger.due();

    expect(others).toEqual([]);
    expect(merged).toEqual({
      id: expect.stringMatching(UUID_V7),
      organizationId: "0190a000-0000-4000-8000-00000000000a",
      credentialType: "api_key",
      credentialId: "0190a000-0000-7000-8000-0000000000c1",
      userId: null,
      operation: "organization.read",
      method: "GET",
      status: 403,
      outcome: "denied",
      reason: "scope",
      durationMs: null,
      count: 2,
      correlationId: "0190a000-0000-7000-8000-0000000000e3",
      createdAt: new Date("2027-02-15T12:00:20.000Z"),
    });
    expect([
      "0190a000-0000-7000-8000-000000000001",
      "0190a000-0000-7000-8000-000000000002",
      "0190a000-0000-7000-8000-000000000003",
    ]).not.toContain(merged?.id);
  });
});

describe("the minute of a refusal", () => {
  it("starts with the first refusal, not with the minute of the clock", () => {
    const merger = openMerger();
    merger.goTo(30_000);
    expect(merger.refuse()?.count).toBe(1);
    merger.goTo(89_999);
    expect(merger.refuse()).toBeNull();
    expect(merger.due()).toEqual([]);
    merger.goTo(90_000);
    expect(countsOf(merger.due())).toEqual([1]);
    expect(merger.refuse()?.count).toBe(1);
  });

  it("does not get longer with later refusals", () => {
    const merger = openMerger();
    merger.refuse();
    merger.goTo(59_000);
    merger.refuse();
    merger.goTo(60_000);

    expect(countsOf(merger.due())).toEqual([1]);
  });

  it("is over at 60,000 ms, so a refusal then is a new first row", () => {
    const merger = openMerger();
    merger.refuse();
    merger.goTo(60_000);

    expect(merger.refuse()?.count).toBe(1);
    expect(merger.due()).toEqual([]);
  });

  it("keeps the sum of an ended minute when the next one starts before anyone asked for it", () => {
    const merger = openMerger();
    merger.refuse();
    merger.goTo(10_000);
    merger.refuse();
    merger.refuse();
    merger.goTo(60_000);

    expect(merger.refuse()?.count).toBe(1);
    expect(merger.refuse()).toBeNull();
    const ended = merger.due();
    expect(countsOf(ended)).toEqual([2]);
    expect(ended[0]?.createdAt).toEqual(new Date("2027-02-15T12:00:10.000Z"));
    merger.goTo(120_000);
    expect(countsOf(merger.due())).toEqual([1]);
  });

  it("ends for each key on its own", () => {
    const merger = openMerger();
    merger.refuse({ operation: "organization.read" });
    merger.refuse({ operation: "organization.read" });
    merger.goTo(30_000);
    merger.refuse({ operation: "members.list" });
    merger.refuse({ operation: "members.list" });

    merger.goTo(60_000);
    expect(merger.due().map(({ operation }) => operation)).toEqual([
      "organization.read",
    ]);
    merger.goTo(90_000);
    expect(merger.due().map(({ operation }) => operation)).toEqual([
      "members.list",
    ]);
  });
});

describe("refusals that differ", () => {
  it.each<[string, Partial<CallRow>]>([
    ["credential type", { credentialType: "oauth_token" }],
    ["credential", { credentialId: "0190a000-0000-7000-8000-0000000000c2" }],
    ["operation", { operation: "members.list" }],
    ["outcome", { outcome: "rate_limited" }],
    ["reason", { reason: "expired" }],
    ["empty reason", { reason: null }],
    ["organization", { organizationId: ORG_B }],
    ["user", { userId: BASIA }],
  ])("by %s have their own first and merged rows", (_, other) => {
    const merger = openMerger();

    expect(merger.refuse()).toMatchObject({ count: 1 });
    expect(merger.refuse(other)).toMatchObject({ count: 1, ...other });
    expect(merger.refuse()).toBeNull();
    expect(merger.refuse(other)).toBeNull();
    expect(merger.refuse(other)).toBeNull();

    merger.goTo(60_000);
    const merged = merger.due();
    expect(merged).toHaveLength(2);
    expect(merged.find(({ count }) => count === 1)).toMatchObject({
      organizationId: "0190a000-0000-4000-8000-00000000000a",
      credentialType: "api_key",
      credentialId: "0190a000-0000-7000-8000-0000000000c1",
      operation: "organization.read",
      outcome: "denied",
      reason: "scope",
    });
    expect(merged.find(({ count }) => count === 2)).toMatchObject(other);
  });

  it("by the user of one app give each user an own row and an own sum", () => {
    const merger = openMerger();
    const atOnce = [ANNA, BASIA, ANNA, BASIA, ANNA].map((userId) =>
      merger.refuse({
        credentialType: "oauth_client",
        credentialId: "client-1",
        userId,
        status: null,
        reason: null,
      }),
    );

    expect(
      atOnce.map((row) => row && { userId: row.userId, count: row.count }),
    ).toEqual([
      { userId: ANNA, count: 1 },
      { userId: BASIA, count: 1 },
      null,
      null,
      null,
    ]);
    merger.goTo(60_000);
    expect(
      merger.due().map(({ userId, count }) => ({ userId, count })),
    ).toEqual([
      { userId: ANNA, count: 2 },
      { userId: BASIA, count: 1 },
    ]);
  });

  it("are not mixed up when joined parts of the key look the same", () => {
    const merger = openMerger();

    expect(
      merger.refuse({ credentialId: "a:b", operation: "c" }),
    ).not.toBeNull();
    expect(
      merger.refuse({ credentialId: "a", operation: "b:c" }),
    ).not.toBeNull();
  });
});

describe("drain", () => {
  it("gives the sums of minutes that are still open, once", () => {
    const merger = openMerger();
    merger.refuse();
    merger.refuse();
    merger.refuse();
    merger.refuse({ operation: "members.list" });
    merger.refuse({ operation: "members.list" });

    expect(
      Object.fromEntries(
        merger.drain().map(({ operation, count }) => [operation, count]),
      ),
    ).toEqual({ "organization.read": 2, "members.list": 1 });
    expect(merger.drain()).toEqual([]);
    merger.goTo(60_000);
    expect(merger.due()).toEqual([]);
  });

  it("also gives the sum of a minute that ended and was not asked for", () => {
    const merger = openMerger();
    merger.refuse();
    merger.refuse();
    merger.goTo(60_000);
    merger.refuse();
    merger.refuse();
    merger.refuse();

    expect(countsOf(merger.drain()).sort()).toEqual([1, 2]);
  });
});

describe("what is written", () => {
  const steps = fc.array(
    fc.record({
      wait: fc.constantFrom(0, 1, 7_000, 59_999, 60_000, 61_000),
      credentialId: fc.constantFrom("one", "two"),
      operation: fc.constantFrom("organization.read", "members.list"),
      reason: fc.constantFrom("scope" as const, "revoked" as const, null),
      userId: fc.constantFrom(ANNA, BASIA, null),
      asksForDue: fc.boolean(),
    }),
    { minLength: 1, maxLength: 80 },
  );

  test.prop([steps])(
    "counts every accepted refusal once and never repeats an id",
    (refusals) => {
      const merger = openMerger();
      const written: CallRow[] = [];
      let time = 0;
      for (const { wait, asksForDue, ...key } of refusals) {
        time += wait;
        merger.goTo(time);
        const row = merger.refuse(key);
        if (row !== null) {
          written.push(row);
        }
        if (asksForDue) {
          written.push(...merger.due());
        }
      }
      written.push(...merger.drain());

      expect(written.reduce((sum, { count }) => sum + count, 0)).toBe(
        refusals.length,
      );
      expect(new Set(written.map(({ id }) => id)).size).toBe(written.length);
    },
  );

  it("is two rows a minute for a flood of 1,800 refusals in three minutes", () => {
    const merger = openMerger();
    const written: CallRow[] = [];
    Array.from({ length: 1800 }).forEach((_, index) => {
      merger.goTo(index * 100);
      written.push(...merger.due());
      const row = merger.refuse();
      if (row !== null) {
        written.push(row);
      }
    });
    merger.goTo(180_000);
    written.push(...merger.due());

    expect(countsOf(written)).toEqual([1, 599, 1, 599, 1, 599]);
  });
});
