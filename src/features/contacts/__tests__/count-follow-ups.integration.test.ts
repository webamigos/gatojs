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
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { countFollowUpsQuery } from "../services/queries/count-follow-ups-query";
import { listFollowUpsQuery } from "../services/queries/list-follow-ups-query";
import {
  createWorld,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  type Parties,
  type SeededReasons,
  seedWorkOfThreePeople,
} from "./follow-up-list-fixture";
import {
  CLOSED,
  LATE_EVENING,
  seedFollowUp,
  seedReason,
  setTimezone,
} from "./follow-ups-fixture";
import { ANNA, seedPerson } from "./people-fixture";

interface Numbers {
  overdue: number;
  today: number;
  later: number;
  lateReason: number;
  noAnswer: number;
  quoteSent: number;
  withoutReason: number;
}

const DAY = "2027-03-03";

let world: World;
let parties: Parties;

const seed = (dueOn: string, fields: object) =>
  seedFollowUp(world.orgA, dueOn, { assigneeId: world.marek.id, ...fields });

async function rowsAfterAClick(filters: object): Promise<number> {
  return (await listFollowUpsQuery(filters)).totalItems;
}

async function expectNumbers(
  reasons: SeededReasons,
  filters: object,
  numbers: Numbers,
): Promise<void> {
  const { overdue, today, later, withoutReason } = numbers;

  expect(await countFollowUpsQuery(filters)).toStrictEqual({
    states: { overdue, today, later },
    reasons: [
      { id: reasons.late, name: "late", count: numbers.lateReason },
      { id: reasons.noAnswer, name: "No answer", count: numbers.noAnswer },
      { id: reasons.quoteSent, name: "Quote sent", count: numbers.quoteSent },
    ],
    withoutReason,
  });
  expect({
    overdue: await rowsAfterAClick({ ...filters, state: "overdue" }),
    today: await rowsAfterAClick({ ...filters, state: "today" }),
    later: await rowsAfterAClick({ ...filters, state: "later" }),
    lateReason: await rowsAfterAClick({ ...filters, reason: reasons.late }),
    noAnswer: await rowsAfterAClick({ ...filters, reason: reasons.noAnswer }),
    quoteSent: await rowsAfterAClick({ ...filters, reason: reasons.quoteSent }),
    withoutReason: await rowsAfterAClick({ ...filters, reason: "none" }),
  }).toEqual(numbers);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: LATE_EVENING });
  world = await createWorld();
  await setTimezone(world.orgA, "Europe/Warsaw");
  await signInAs(world.marek, world.orgA);
  parties = {
    companyId: await seedCompany(world.orgA, "Northwind"),
    personId: await seedPerson(world.orgA, ANNA),
  };
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the numbers of follow-ups, each equal to the rows after a click on it", () => {
  let reasons: SeededReasons;

  beforeEach(async () => {
    reasons = await seedWorkOfThreePeople(world, parties);
  });

  it("are of the signed-in person without a filter", async () => {
    const numbers = {
      overdue: 4,
      today: 3,
      later: 5,
      lateReason: 0,
      noAnswer: 4,
      quoteSent: 3,
      withoutReason: 5,
    };

    for (const filters of [
      {},
      { assignee: "mine" },
      { assignee: world.marek.id },
      { assignee: ["everyone", "nobody"] },
    ]) {
      await expectNumbers(reasons, filters, numbers);
    }
  });

  it("are of everyone, of nobody or of one person", async () => {
    await expectNumbers(
      reasons,
      { assignee: "everyone" },
      {
        overdue: 7,
        today: 6,
        later: 11,
        lateReason: 0,
        noAnswer: 7,
        quoteSent: 9,
        withoutReason: 8,
      },
    );
    await expectNumbers(
      reasons,
      { assignee: "nobody" },
      {
        overdue: 2,
        today: 0,
        later: 3,
        lateReason: 0,
        noAnswer: 1,
        quoteSent: 3,
        withoutReason: 1,
      },
    );
    await expectNumbers(
      reasons,
      { assignee: world.olga.id },
      {
        overdue: 1,
        today: 3,
        later: 3,
        lateReason: 0,
        noAnswer: 2,
        quoteSent: 3,
        withoutReason: 2,
      },
    );
  });

  it("of the states, and not of the reasons, follow the chosen reason", async () => {
    const ofReasons = {
      lateReason: 0,
      noAnswer: 4,
      quoteSent: 3,
      withoutReason: 5,
    };

    await expectNumbers(
      reasons,
      { reason: reasons.noAnswer },
      { ...ofReasons, overdue: 3, today: 1, later: 0 },
    );
    await expectNumbers(
      reasons,
      { reason: "none" },
      { ...ofReasons, overdue: 1, today: 0, later: 4 },
    );
    await expectNumbers(
      reasons,
      { reason: reasons.late },
      { ...ofReasons, overdue: 0, today: 0, later: 0 },
    );
  });

  it("of the reasons, and not of the states, follow the chosen state", async () => {
    const ofStates = { overdue: 4, today: 3, later: 5, lateReason: 0 };

    await expectNumbers(
      reasons,
      { state: "overdue" },
      { ...ofStates, noAnswer: 3, quoteSent: 0, withoutReason: 1 },
    );
    await expectNumbers(
      reasons,
      { state: "today" },
      { ...ofStates, noAnswer: 1, quoteSent: 2, withoutReason: 0 },
    );
    await expectNumbers(
      reasons,
      { state: "later" },
      { ...ofStates, noAnswer: 0, quoteSent: 1, withoutReason: 4 },
    );
  });

  it("follow a person, a reason and a state chosen together", async () => {
    await expectNumbers(
      reasons,
      {
        assignee: world.olga.id,
        reason: reasons.quoteSent,
        state: "later",
      },
      {
        overdue: 1,
        today: 0,
        later: 2,
        lateReason: 0,
        noAnswer: 0,
        quoteSent: 2,
        withoutReason: 1,
      },
    );
    await expectNumbers(
      reasons,
      { assignee: "everyone", reason: reasons.noAnswer, state: "overdue" },
      {
        overdue: 4,
        today: 3,
        later: 0,
        lateReason: 0,
        noAnswer: 4,
        quoteSent: 1,
        withoutReason: 2,
      },
    );
  });

  it("do not depend on the page", async () => {
    expect(
      await countFollowUpsQuery({ page: "3", pageSize: "25" }),
    ).toMatchObject({
      states: { overdue: 4, today: 3, later: 5 },
      withoutReason: 5,
    });
  });

  it("use the day in the timezone of the organization", async () => {
    await setTimezone(world.orgA, "America/New_York");

    await expectNumbers(
      reasons,
      { state: "today" },
      {
        overdue: 0,
        today: 4,
        later: 8,
        lateReason: 0,
        noAnswer: 3,
        quoteSent: 0,
        withoutReason: 1,
      },
    );
  });
});

describe("the reasons with their numbers", () => {
  it("are all of the organization, by name without the size of letters", async () => {
    const zeta = await seedReason(world.orgA, "Zeta");
    const beta = await seedReason(world.orgA, "beta");
    const late = await seedReason(world.orgA, "Late");
    const alpine = await seedReason(world.orgA, "alpine");
    await seed(DAY, { ...parties, reasonId: zeta });

    expect((await countFollowUpsQuery({})).reasons).toStrictEqual([
      { id: alpine, name: "alpine", count: 0 },
      { id: beta, name: "beta", count: 0 },
      { id: late, name: "Late", count: 0 },
      { id: zeta, name: "Zeta", count: 1 },
    ]);
  });

  it("are none, with zeros, in a new organization", async () => {
    expect(await countFollowUpsQuery(undefined)).toStrictEqual({
      states: { overdue: 0, today: 0, later: 0 },
      reasons: [],
      withoutReason: 0,
    });
  });
});

describe("a follow-up that is in no number", () => {
  it("is a closed one or one of an archived company or person", async () => {
    const reasonId = await seedReason(world.orgA, "No answer");
    const archivedAt = SAVED_AT;
    const old = await seedCompany(world.orgA, "Old", { archivedAt });
    const ewa = await seedPerson(world.orgA, { firstName: "Ewa", archivedAt });
    const { companyId, personId } = parties;
    for (const hidden of [
      { companyId, ...CLOSED },
      { personId, ...CLOSED },
      { ...parties, closedAt: SAVED_AT, outcome: "cancelled" },
      { companyId: old },
      { companyId: old, personId },
      { personId: ewa },
      { companyId, personId: ewa },
    ]) {
      await seed("2027-03-01", { ...hidden, reasonId });
      await seed("2027-03-02", hidden);
      await seed("2027-03-03", hidden);
    }

    for (const filters of [
      {},
      { assignee: "everyone" },
      { reason: reasonId },
      { state: "today" },
    ]) {
      expect(await countFollowUpsQuery(filters)).toStrictEqual({
        states: { overdue: 0, today: 0, later: 0 },
        reasons: [{ id: reasonId, name: "No answer", count: 0 }],
        withoutReason: 0,
      });
    }
  });

  it("is one of another organization, also assigned to the same person", async () => {
    const own = await seedReason(world.orgA, "No answer");
    const foreign = await seedReason(world.orgB, "Foreign");
    const companyId = await seedCompany(world.orgB, "Foreign");
    const personId = await seedPerson(world.orgB, ANNA);
    await seed(DAY, { ...parties, reasonId: own });
    for (const assigneeId of [world.marek.id, world.celina.id, null]) {
      await seedFollowUp(world.orgB, DAY, {
        companyId,
        assigneeId,
        reasonId: foreign,
      });
      await seedFollowUp(world.orgB, DAY, { personId, assigneeId });
    }
    const ownReason = { id: own, name: "No answer" };

    for (const filters of [{}, { assignee: "everyone" }]) {
      expect(await countFollowUpsQuery(filters)).toStrictEqual({
        states: { overdue: 0, today: 0, later: 1 },
        reasons: [{ ...ownReason, count: 1 }],
        withoutReason: 0,
      });
    }
    for (const assignee of ["nobody", world.celina.id, UNKNOWN_ID]) {
      expect(await countFollowUpsQuery({ assignee })).toStrictEqual({
        states: { overdue: 0, today: 0, later: 0 },
        reasons: [{ ...ownReason, count: 0 }],
        withoutReason: 0,
      });
    }
    for (const reason of [foreign, UNKNOWN_ID]) {
      expect(await countFollowUpsQuery({ reason })).toStrictEqual({
        states: { overdue: 0, today: 0, later: 0 },
        reasons: [{ ...ownReason, count: 1 }],
        withoutReason: 0,
      });
    }

    await signInAs(world.celina, world.orgB);

    expect(await countFollowUpsQuery({ assignee: "everyone" })).toMatchObject({
      reasons: [{ id: foreign, name: "Foreign", count: 3 }],
      withoutReason: 3,
    });
  });
});

it("a visitor without a session is sent to the sign-in page", async () => {
  signOut();

  await expect(countFollowUpsQuery({})).rejects.toMatchObject(
    REDIRECT_TO_SIGN_IN,
  );
});
