import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  contextOf,
  countersOf,
  createWorld,
  endOpenTransactions,
  growingAfterFirstRead,
  holdTransaction,
  inRequestOf,
  numbersIn,
  preview,
  requests,
  seedCounter,
  transact,
  type World,
} from "../../__tests__/numbering-database-fixture";
import { previewNextNumber } from "../../api";

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterEach(async () => {
  vi.useRealTimers();
  await endOpenTransactions();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("previewNextNumber", () => {
  it("shows the same next number twice and reserves nothing", async () => {
    await seedCounter(world.orgA, 5);

    expect(await preview(world.orgA)).toEqual({
      number: "REQ/6/01/2027",
      value: 6,
    });
    expect(await preview(world.orgA)).toEqual({
      number: "REQ/6/01/2027",
      value: 6,
    });
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 5 },
    ]);
  });

  it("shows 1 for a month, key or organization without a counter and creates none", async () => {
    await seedCounter(world.orgA, 5);

    expect(await preview(world.orgB)).toEqual({
      number: "REQ/1/01/2027",
      value: 1,
    });
    expect(await preview(world.orgA, requests, "2027-02-01")).toEqual({
      number: "REQ/1/02/2027",
      value: 1,
    });
    expect(
      await preview(world.orgA, { ...requests, key: "requests.other" }),
    ).toEqual({ number: "REQ/1/01/2027", value: 1 });
    expect(await countersOf(world.orgB)).toEqual([]);
    expect(await countersOf(world.orgA)).toHaveLength(1);
  });

  it("uses today in the timezone of the organization without a day", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-31T23:30:00.000Z"),
    });
    const today = (timezone: string) =>
      inRequestOf(world.orgA, () =>
        previewNextNumber(contextOf(world.orgA, timezone), requests),
      );

    expect(await today("Europe/Warsaw")).toMatchObject({
      number: "REQ/1/01/2027",
    });
    expect(await today("America/New_York")).toMatchObject({
      number: "REQ/1/12/2026",
    });
  });
});

describe("previewNextNumber in a month without numbers left", () => {
  it.each([999_999_999, 1_000_000_000])(
    "reports used up numbers when the counter is at %i",
    async (lastValue) => {
      await seedCounter(world.orgA, lastValue);

      await expect(preview(world.orgA)).rejects.toMatchObject({
        name: "DomainError",
        code: "numbering.numbers-used-up",
      });
    },
  );

  it("shows 999,999,999 as the last number", async () => {
    await seedCounter(world.orgA, 999_999_998);

    expect(await preview(world.orgA)).toEqual({
      number: "REQ/999999999/01/2027",
      value: 999_999_999,
    });
  });
});

describe("raiseSequence", () => {
  it.each([
    [5, 57, "REQ/58/01/2027"],
    [5, 3, "REQ/6/01/2027"],
    [undefined, 57, "REQ/58/01/2027"],
    [undefined, 1, "REQ/2/01/2027"],
  ])(
    "with the counter at %s, a raise to %i makes %s the next number",
    async (lastValue, value, following) => {
      if (lastValue !== undefined) {
        await seedCounter(world.orgA, lastValue);
      }
      await seedCounter(world.orgB, 5);

      await transact(world.orgA, ({ raise }) => raise("2027-01-31", value));

      expect(await transact(world.orgA, ({ next }) => next())).toMatchObject({
        number: following,
      });
      expect(await countersOf(world.orgB)).toEqual([
        { key: "requests.request", period: "2027-01", lastValue: 5 },
      ]);
    },
  );

  it("raises only the month of the day, up to 999,999,999", async () => {
    await seedCounter(world.orgA, 5);

    await transact(world.orgA, ({ raise }) => raise("2027-02-01", 999_999_999));

    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 5 },
      { key: "requests.request", period: "2027-02", lastValue: 999_999_999 },
    ]);
  });

  it("has no limit on how far it raises an existing counter", async () => {
    await seedCounter(world.orgA, 5);

    await transact(world.orgA, ({ raise }) => raise("2027-01-31", 10_006));
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 10_006 },
    ]);
    await transact(world.orgA, ({ raise }) => raise("2027-01-31", 5_000_000));
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 5_000_000 },
    ]);
  });

  it.each([
    [20, 20],
    [8, 10],
    [10, 10],
  ])(
    "raised to 10 with a counter that grows from 5 to %i between the read and the write, ends at %i",
    async (grownTo, lastValue) => {
      await seedCounter(world.orgA, 5);

      const hasGrown = await prisma.$transaction(async (tx) => {
        const growing = growingAfterFirstRead(tx, world.orgA, grownTo);
        await numbersIn(growing.tx, world.orgA).raise("2027-01-31", 10);
        return growing.hasGrown();
      });

      expect(hasGrown).toBe(true);
      expect(await countersOf(world.orgA)).toEqual([
        { key: "requests.request", period: "2027-01", lastValue },
      ]);
    },
  );

  it.each([0, -1, 1.5, 1_000_000_000])(
    "refuses the value %d and writes nothing",
    async (value) => {
      await expect(
        transact(world.orgA, ({ raise }) => raise("2027-01-31", value)),
      ).rejects.toThrow(RangeError);
      expect(await countersOf(world.orgA)).toEqual([]);
    },
  );

  it("never lowers a counter that rose while the raise waited", async () => {
    await seedCounter(world.orgA, 5);
    const automatic = await holdTransaction(world.orgA, async ({ next }) => {
      await next();
      await next();
      return next();
    });
    const raised = transact(world.orgA, ({ raise }) => raise("2027-01-31", 7));

    await automatic.untilOneWaits();
    await automatic.commit();
    await raised;

    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 8 },
    ]);
  });
});
