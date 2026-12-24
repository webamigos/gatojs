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
  countersOf,
  createWorld,
  endOpenTransactions,
  freeText,
  holdTransaction,
  meetingPoint,
  requests,
  savedNumbers,
  seedCounter,
  transact,
  type World,
} from "../../__tests__/numbering-database-fixture";
import { withUniqueNumber } from "../../api";

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterEach(async () => {
  await endOpenTransactions();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function claimAndSave(text: string) {
  return withUniqueNumber(requests, () =>
    transact(world.orgA, async ({ claim, save }) => {
      const claimed = await claim(text);
      await save(claimed.number);
      return claimed;
    }),
  );
}

function takeNext() {
  return transact(world.orgA, async ({ next, save }) => {
    const taken = await next();
    await save(taken.number);
    return taken.number;
  });
}

const NUMBER_TAKEN = {
  name: "DomainError",
  code: "numbering.number-taken",
};

const NUMBER_INVALID = {
  name: "DomainError",
  code: "numbering.number-invalid",
};

describe("claimNumber", () => {
  it.each([
    [6, 0, "REQ/7/01/2027"],
    [100, 94, "REQ/101/01/2027"],
    [5, 0, "REQ/6/01/2027"],
    [3, 0, "REQ/6/01/2027"],
  ])(
    "with the counter at 5, %i skips %i numbers and %s comes next",
    async (value, skipped, following) => {
      await seedCounter(world.orgA, 5);
      await seedCounter(world.orgB, 5);
      const number = `REQ/${value}/01/2027`;

      expect(await transact(world.orgA, ({ claim }) => claim(number))).toEqual({
        number,
        value,
        skipped,
      });
      expect(await transact(world.orgA, ({ next }) => next())).toMatchObject({
        number: following,
      });
      expect(await countersOf(world.orgB)).toEqual([
        { key: "requests.request", period: "2027-01", lastValue: 5 },
      ]);
    },
  );

  it("raises the month in the number, which had no counter, and not this month", async () => {
    await seedCounter(world.orgA, 5);

    expect(
      await transact(world.orgA, ({ claim }) => claim("REQ/9/03/2027")),
    ).toEqual({ number: "REQ/9/03/2027", value: 9, skipped: 8 });
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 5 },
      { key: "requests.request", period: "2027-03", lastValue: 9 },
    ]);
  });

  it.each([
    [
      "an existing",
      5,
      [{ key: "requests.request", period: "2027-01", lastValue: 5 }],
    ],
    ["no", undefined, []],
  ])(
    "leaves %s counter as it was after a rollback",
    async (_counter, lastValue, expected) => {
      if (lastValue !== undefined) {
        await seedCounter(world.orgA, lastValue);
      }

      await expect(
        transact(world.orgA, async ({ claim }) => {
          await claim("REQ/100/01/2027");
          throw new Error("the record could not be saved");
        }),
      ).rejects.toThrow("the record could not be saved");

      expect(await countersOf(world.orgA)).toEqual(expected);
    },
  );

  it.each([3, 100])(
    "fails on saving the used number %i and leaves the counter at 5",
    async (value) => {
      await seedCounter(world.orgA, 5);
      const number = `REQ/${value}/01/2027`;
      await transact(world.orgA, ({ save }) => save(number));

      await expect(claimAndSave(number)).rejects.toMatchObject(NUMBER_TAKEN);

      expect(await savedNumbers(world.orgA)).toEqual([number]);
      expect(await countersOf(world.orgA)).toEqual([
        { key: "requests.request", period: "2027-01", lastValue: 5 },
      ]);
    },
  );

  it("allows a number that only another organization uses", async () => {
    await transact(world.orgB, ({ save }) => save("REQ/3/01/2027"));

    expect(await claimAndSave("REQ/3/01/2027")).toMatchObject({ value: 3 });
  });

  it("refuses every manual number when the definition does not allow them", async () => {
    await expect(
      transact(
        world.orgA,
        ({ claim }) => claim("REQ/6/01/2027"),
        automaticOnly,
      ),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "numbering.manual-not-allowed",
    });
    expect(await countersOf(world.orgA)).toEqual([]);
  });

  it.each([
    "OLD-17",
    "REQ/06/01/2027",
    "REQ/6/13/2027",
    "",
    "REQ/6/01/2027\u0000",
  ])("refuses %j when the format is required", async (text) => {
    await expect(
      transact(world.orgA, ({ claim }) => claim(text)),
    ).rejects.toMatchObject(NUMBER_INVALID);
    expect(await countersOf(world.orgA)).toEqual([]);
  });

  it("drops the spaces around a number in the required format", async () => {
    expect(
      await transact(world.orgA, ({ claim }) => claim("  REQ/6/01/2027 ")),
    ).toEqual({ number: "REQ/6/01/2027", value: 6, skipped: 5 });
  });

  it.each([
    ["OLD-17", "OLD-17"],
    [" OLD-17 ", "OLD-17"],
    [` ${"x".repeat(64)} `, "x".repeat(64)],
  ])("takes the free text %j as %j without a counter", async (text, number) => {
    expect(
      await transact(world.orgA, ({ claim }) => claim(text), freeText),
    ).toEqual({ number, value: null, skipped: 0 });
    expect(await countersOf(world.orgA)).toEqual([]);
  });

  it("raises the counter for free text in the format of the numbering", async () => {
    expect(
      await transact(
        world.orgA,
        ({ claim }) => claim("REQ/6/01/2027"),
        freeText,
      ),
    ).toEqual({ number: "REQ/6/01/2027", value: 6, skipped: 5 });
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.free", period: "2027-01", lastValue: 6 },
    ]);
  });

  it.each([
    ["no text", ""],
    ["only spaces", "   "],
    ["65 characters", "x".repeat(65)],
    ["a line break", "OLD\n17"],
    ["a carriage return", "OLD\r17"],
    ["a null character", "OLD\u000017"],
  ])("refuses free text with %s", async (_problem, text) => {
    await expect(
      transact(world.orgA, ({ claim }) => claim(text), freeText),
    ).rejects.toMatchObject(NUMBER_INVALID);
  });
});

describe("claimNumber in transactions at the same time", () => {
  it("gives the next number 7 after an open transaction claimed 6", async () => {
    await seedCounter(world.orgA, 5);
    const manual = await holdTransaction(world.orgA, async ({ claim, save }) =>
      save((await claim("REQ/6/01/2027")).number),
    );
    const automatic = takeNext();

    await manual.untilOneWaits();
    await manual.commit();

    expect(await automatic).toBe("REQ/7/01/2027");
  });

  it("refuses 6 after an open transaction took it as the next number", async () => {
    await seedCounter(world.orgA, 5);
    const automatic = await holdTransaction(
      world.orgA,
      async ({ next, save }) => save((await next()).number),
    );
    const manual = claimAndSave("REQ/6/01/2027");
    const refused = expect(manual).rejects.toMatchObject(NUMBER_TAKEN);

    await automatic.untilOneWaits();
    await automatic.commit();
    await refused;

    expect(await savedNumbers(world.orgA)).toEqual(["REQ/6/01/2027"]);
  });

  it("takes 6 when the open transaction with the next number rolls back", async () => {
    await seedCounter(world.orgA, 5);
    const automatic = await holdTransaction(world.orgA, ({ next }) => next());
    const manual = claimAndSave("REQ/6/01/2027");

    await automatic.untilOneWaits();
    await automatic.rollBack();

    expect(await manual).toEqual({
      number: "REQ/6/01/2027",
      value: 6,
      skipped: 0,
    });
  });

  it("locks the counter also when the claimed number only fills a gap", async () => {
    await seedCounter(world.orgA, 5);
    const manual = await holdTransaction(world.orgA, ({ claim }) =>
      claim("REQ/3/01/2027"),
    );
    const automatic = takeNext();

    await manual.untilOneWaits();
    await manual.commit();

    expect(await automatic).toBe("REQ/6/01/2027");
  });

  it("never lowers a counter that rose while the claim waited", async () => {
    await seedCounter(world.orgA, 5);
    const automatic = await holdTransaction(world.orgA, async ({ next }) => {
      await next();
      await next();
      return next();
    });
    const manual = transact(world.orgA, ({ claim }) => claim("REQ/7/01/2027"));

    await automatic.untilOneWaits();
    await automatic.commit();

    expect(automatic.result.value).toBe(8);
    expect(await manual).toMatchObject({ value: 7, skipped: 0 });
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 8 },
    ]);
  });

  it("lets five first claims of a month create one counter with the highest value", async () => {
    const meet = meetingPoint(5);
    const claims = [4, 2, 5, 1, 3].map((value) =>
      transact(world.orgA, async ({ claim }) => {
        await meet();
        return (await claim(`REQ/${value}/01/2027`)).value;
      }),
    );

    expect(await Promise.all(claims)).toEqual([4, 2, 5, 1, 3]);
    expect(await countersOf(world.orgA)).toEqual([
      { key: "requests.request", period: "2027-01", lastValue: 5 },
    ]);
  });
});
