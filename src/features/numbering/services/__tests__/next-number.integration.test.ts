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
  automaticOnly,
  contextOf,
  countersOf,
  createWorld,
  endOpenTransactions,
  holdTransaction,
  inRequestOf,
  meetingPoint,
  requests,
  savedNumbers,
  seedCounter,
  transact,
  type World,
} from "../../__tests__/numbering-database-fixture";
import { nextNumber } from "../../api";
import { defineNumbering } from "../../define-numbering";

const NUMBERS_USED_UP = {
  name: "DomainError",
  code: "numbering.numbers-used-up",
};

const shortYear = defineNumbering({
  key: "requests.short-year",
  model: "OrganizationModuleSetup",
  field: "moduleKey",
  format: "S/{n}/{MM}/{YY}",
  reset: "monthly",
});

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

describe("nextNumber", () => {
  it("counts from 1 in each month and continues the month of the document", async () => {
    const { orgA } = world;

    expect(await transact(orgA, ({ next }) => next("2027-01-05"))).toEqual({
      number: "REQ/1/01/2027",
      value: 1,
      period: "2027-01",
    });
    expect(await transact(orgA, ({ next }) => next("2027-01-05"))).toEqual({
      number: "REQ/2/01/2027",
      value: 2,
      period: "2027-01",
    });
    expect(await transact(orgA, ({ next }) => next("2027-02-01"))).toEqual({
      number: "REQ/1/02/2027",
      value: 1,
      period: "2027-02",
    });
    expect(await transact(orgA, ({ next }) => next("2027-01-20"))).toEqual({
      number: "REQ/3/01/2027",
      value: 3,
      period: "2027-01",
    });
  });

  it("uses today in the timezone of the organization without a day", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-31T23:30:00.000Z"),
    });
    const today = (organizationId: string, timezone: string) =>
      prisma.$transaction((tx) =>
        inRequestOf(organizationId, () =>
          nextNumber(tx, contextOf(organizationId, timezone), requests),
        ),
      );

    expect(await today(world.orgA, "Europe/Warsaw")).toMatchObject({
      number: "REQ/1/01/2027",
    });
    expect(await today(world.orgB, "America/New_York")).toMatchObject({
      number: "REQ/1/12/2026",
    });
  });

  it("keeps the counters of organizations and keys apart", async () => {
    const { orgA, orgB } = world;
    await seedCounter(orgA, 5);

    expect(await transact(orgB, ({ next }) => next())).toMatchObject({
      number: "REQ/1/01/2027",
    });
    expect(
      await transact(orgA, ({ next }) => next(), automaticOnly),
    ).toMatchObject({ number: "AUT/1/01/2027" });
    expect(await countersOf(orgA)).toEqual([
      { key: "requests.automatic", period: "2027-01", lastValue: 1 },
      { key: "requests.request", period: "2027-01", lastValue: 5 },
    ]);
  });

  it("does not use the number of a deleted record again", async () => {
    const { orgA } = world;
    await transact(orgA, async ({ next, save }) => save((await next()).number));
    await prisma.organizationModuleSetup.deleteMany({
      where: { organizationId: orgA, moduleKey: "REQ/1/01/2027" },
    });

    expect(await transact(orgA, ({ next }) => next())).toMatchObject({
      number: "REQ/2/01/2027",
    });
  });

  it("continues the counter after the format changed", async () => {
    await seedCounter(world.orgA, 5);
    const changed = {
      ...defineNumbering({
        key: "requests.changed",
        model: "OrganizationModuleSetup",
        field: "moduleKey",
        format: "R-{n}-{MM}-{YYYY}",
        reset: "monthly",
      }),
      key: "requests.request",
    };

    expect(
      await transact(world.orgA, ({ next }) => next(), changed),
    ).toMatchObject({ number: "R-6-01-2027" });
  });

  it("stops at 999,999,999 and leaves the counter there", async () => {
    await seedCounter(world.orgA, 999_999_998);

    expect(await transact(world.orgA, ({ next }) => next())).toMatchObject({
      number: "REQ/999999999/01/2027",
    });
    await expect(
      transact(world.orgA, ({ next }) => next()),
    ).rejects.toMatchObject(NUMBERS_USED_UP);
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 999_999_999 },
    ]);
  });

  it("reports used up numbers also for a counter above 999,999,999", async () => {
    await seedCounter(world.orgA, 1_000_000_000);

    await expect(
      transact(world.orgA, ({ next }) => next()),
    ).rejects.toMatchObject(NUMBERS_USED_UP);
  });

  it("still counts in another month and organization when one month is used up", async () => {
    await seedCounter(world.orgA, 999_999_999);

    expect(
      await transact(world.orgA, ({ next }) => next("2027-02-01")),
    ).toMatchObject({ number: "REQ/1/02/2027" });
    expect(await transact(world.orgB, ({ next }) => next())).toMatchObject({
      number: "REQ/1/01/2027",
    });
  });

  it("keeps the RangeError for a year the format cannot hold", async () => {
    await expect(
      transact(world.orgA, ({ next }) => next("1999-12-31"), shortYear),
    ).rejects.toThrow(RangeError);
    expect(await countersOf(world.orgA)).toEqual([]);
  });

  it("loses the counters of a deleted organization and no others", async () => {
    await seedCounter(world.orgA, 5);
    await seedCounter(world.orgB, 9);

    await prisma.organization.delete({ where: { id: world.orgB } });

    expect(await countersOf(world.orgB)).toEqual([]);
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 5 },
    ]);
  });
});

describe("nextNumber in transactions at the same time", () => {
  it("gives 32 saved records the numbers 1 to 32 when 8 of 40 transactions roll back", async () => {
    const { orgA } = world;
    const meet = meetingPoint(5);

    const outcomes = await Promise.allSettled(
      Array.from({ length: 40 }, (_, index) =>
        transact(orgA, async ({ next, save }) => {
          await meet();
          await save((await next()).number);
          if (index % 5 === 4) {
            throw new Error("the record could not be saved");
          }
        }),
      ),
    );

    expect(
      outcomes
        .filter((outcome) => outcome.status === "rejected")
        .map(({ reason }) => (reason as Error).message),
    ).toEqual([
      "the record could not be saved",
      "the record could not be saved",
      "the record could not be saved",
      "the record could not be saved",
      "the record could not be saved",
      "the record could not be saved",
      "the record could not be saved",
      "the record could not be saved",
    ]);
    const values = (await savedNumbers(orgA)).map((number) =>
      Number(number.split("/")[1]),
    );
    expect(values.sort((left, right) => left - right)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32,
    ]);
    expect(await countersOf(orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 32 },
    ]);
  });

  it.each([
    ["a missing", undefined, "rollBack", "REQ/1/01/2027", "REQ/1/01/2027"],
    ["a missing", undefined, "commit", "REQ/1/01/2027", "REQ/2/01/2027"],
    ["an existing", 5, "rollBack", "REQ/6/01/2027", "REQ/6/01/2027"],
    ["an existing", 5, "commit", "REQ/6/01/2027", "REQ/7/01/2027"],
  ] as const)(
    "waits for the first transaction with %s counter (last value %s): after its %s, %s is followed by %s",
    async (_counter, lastValue, end, firstNumber, secondNumber) => {
      const { orgA } = world;
      if (lastValue !== undefined) {
        await seedCounter(orgA, lastValue);
      }
      const first = await holdTransaction(orgA, ({ next }) => next());
      const second = transact(orgA, ({ next }) => next());

      await first.untilOneWaits();
      await first[end]();

      expect(first.result.number).toBe(firstNumber);
      expect((await second).number).toBe(secondNumber);
    },
  );

  it("does not wait for another key, month or organization", async () => {
    const { orgA, orgB } = world;
    await seedCounter(orgA, 5);
    const first = await holdTransaction(orgA, ({ next }) => next());

    expect(
      await transact(orgA, ({ next }) => next(), automaticOnly),
    ).toMatchObject({ value: 1 });
    expect(
      await transact(orgA, ({ next }) => next("2027-02-01")),
    ).toMatchObject({ value: 1 });
    expect(await transact(orgB, ({ next }) => next())).toMatchObject({
      value: 1,
    });

    await first.commit();
  });
});
