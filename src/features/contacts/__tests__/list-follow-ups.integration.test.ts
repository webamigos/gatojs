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
import { restoreCompanyCommand } from "../services/commands/restore-company-command";
import { restorePersonCommand } from "../services/commands/restore-person-command";
import { listFollowUpsQuery } from "../services/queries/list-follow-ups-query";
import {
  createWorld,
  leaveOrganization,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  type NumberedRow,
  type Parties,
  seedNumbered,
} from "./follow-up-list-fixture";
import {
  CLOSED,
  LATE_EVENING,
  seedFollowUp,
  seedReason,
  setTimezone,
} from "./follow-ups-fixture";
import { ANNA, ERASED, seedPerson } from "./people-fixture";

const DAY = "2027-03-03";

const FIRST_PAGE = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "21",
  "22",
  "23",
  "24",
  "25",
];
const SECOND_PAGE = [
  "26",
  "27",
  "28",
  "29",
  "30",
  "31",
  "32",
  "33",
  "34",
  "35",
  "36",
  "37",
  "38",
  "39",
  "40",
  "41",
  "42",
  "43",
  "44",
  "45",
  "46",
  "47",
  "48",
  "49",
  "50",
];
const THIRD_PAGE = ["51", "52", "53", "54", "55"];

let world: World;
let northwind: string;
let anna: string;
let parties: Parties;

const seed = (dueOn: string, fields: object) =>
  seedFollowUp(world.orgA, dueOn, { assigneeId: world.marek.id, ...fields });

async function idsOf(input: unknown): Promise<string[]> {
  const { items, totalItems } = await listFollowUpsQuery(input);
  expect(totalItems).toBe(items.length);
  return items.map(({ id }) => id);
}

async function daysOf(input: unknown): Promise<string[]> {
  const { items, totalItems } = await listFollowUpsQuery(input);
  expect(totalItems).toBe(items.length);
  return items.map(({ dueOn }) => dueOn);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: LATE_EVENING });
  world = await createWorld();
  await setTimezone(world.orgA, "Europe/Warsaw");
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind", { phone: "111 222" });
  anna = await seedPerson(world.orgA, ANNA);
  parties = { companyId: northwind, personId: anna };
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a row of the list of follow-ups", () => {
  it("has the names, the version, the state and the phone, and nothing else", async () => {
    const reason = await seedReason(world.orgA, "Quote sent");
    const id = await seed("2027-03-02", {
      ...parties,
      reasonId: reason,
      note: "First line\nSecond line",
    });

    expect(await listFollowUpsQuery({})).toStrictEqual({
      items: [
        {
          id,
          version: "2027-03-01T09:00:00.000Z",
          dueOn: "2027-03-02",
          state: "today",
          note: "First line\nSecond line",
          reason: { id: reason, name: "Quote sent" },
          assignee: { id: world.marek.id, name: "marek" },
          company: { id: northwind, name: "Northwind" },
          person: { id: anna, name: "Anna Nowak" },
          phone: "555100",
        },
      ],
      totalItems: 1,
      totalPages: 1,
      currentPage: 1,
      pageSize: 50,
    });
  });

  it("has null for what is not there", async () => {
    const silent = await seedCompany(world.orgA, "Silent");
    const id = await seed(DAY, { companyId: silent, assigneeId: null });

    expect(
      (await listFollowUpsQuery({ assignee: "nobody" })).items,
    ).toStrictEqual([
      {
        id,
        version: "2027-03-01T09:00:00.000Z",
        dueOn: "2027-03-03",
        state: "later",
        note: null,
        reason: null,
        assignee: null,
        company: { id: silent, name: "Silent" },
        person: null,
        phone: null,
      },
    ]);
  });

  it("has the phone of the person before the one of the company", async () => {
    const silent = await seedCompany(world.orgA, "Silent");
    const ewa = await seedPerson(world.orgA, { firstName: "Ewa" });
    await seed("2027-03-03", { companyId: northwind, personId: anna });
    await seed("2027-03-04", { companyId: northwind, personId: ewa });
    await seed("2027-03-05", { companyId: northwind });
    await seed("2027-03-06", { personId: anna });
    await seed("2027-03-07", { personId: ewa });
    await seed("2027-03-08", { companyId: silent, personId: anna });
    await seed("2027-03-09", { companyId: silent, personId: ewa });

    expect(
      (await listFollowUpsQuery({})).items.map(({ phone }) => phone),
    ).toEqual(["555100", "111 222", "111 222", "555100", null, "555100", null]);
  });
});

describe("the order and the pages of the list", () => {
  const idOf = (number: number) =>
    `0190a000-0000-7000-8000-${String(number).padStart(12, "0")}`;
  const numbers = Array.from({ length: 55 }, (_value, index) => index + 1);
  const mixed = ["company", "person", "both"] as const;

  const sameDay = (number: number): NumberedRow => ({
    number,
    id: idOf(number),
    dueOn: "2027-04-01",
    kind: mixed[number % 3],
  });
  const daysAgainstIds = (number: number): NumberedRow => ({
    number,
    id: idOf(100 - number),
    dueOn: new Date(Date.UTC(2027, 3, number)).toISOString().slice(0, 10),
    kind: mixed[number % 3],
  });
  const companiesLast = (number: number): NumberedRow => ({
    ...daysAgainstIds(number),
    kind: number > 40 ? "company" : "both",
  });
  const peopleInTheMiddle = (number: number): NumberedRow => ({
    ...sameDay(number),
    kind: number > 20 && number < 31 ? "person" : "company",
  });

  it.each([
    ["one day, every next row of another kind", sameDay],
    ["a day for each row, with ids in the other direction", daysAgainstIds],
    ["rows with only a company at the end", companiesLast],
    ["rows with only a person over the border of a page", peopleInTheMiddle],
    [
      "only a company",
      (number: number): NumberedRow => ({
        ...sameDay(number),
        kind: "company",
      }),
    ],
  ])("continue where the page before ended: %s", async (_name, rowOf) => {
    await seedNumbered(
      world.orgA,
      world.marek.id,
      parties,
      numbers.map(rowOf).toReversed(),
    );
    const pageOf = async (page: string) => {
      const { items, ...summary } = await listFollowUpsQuery({
        page,
        pageSize: "25",
      });
      return { notes: items.map(({ note }) => note), ...summary };
    };
    const summary = { totalItems: 55, totalPages: 3, pageSize: 25 };
    const last = { ...summary, currentPage: 3, notes: THIRD_PAGE };

    expect(await pageOf("1")).toEqual({
      ...summary,
      currentPage: 1,
      notes: FIRST_PAGE,
    });
    expect(await pageOf("2")).toEqual({
      ...summary,
      currentPage: 2,
      notes: SECOND_PAGE,
    });
    expect(await pageOf("3")).toEqual(last);
    expect(await pageOf("4")).toEqual(last);
    expect(await pageOf("1000000")).toEqual(last);
  });

  it("have 50 rows without a page size", async () => {
    await seedNumbered(
      world.orgA,
      world.marek.id,
      parties,
      numbers.map(sameDay),
    );

    const first = await listFollowUpsQuery({});
    const second = await listFollowUpsQuery({ page: "2" });

    expect(first.items.map(({ note }) => note)).toEqual([
      ...FIRST_PAGE,
      ...SECOND_PAGE,
    ]);
    expect(second.items.map(({ note }) => note)).toEqual(THIRD_PAGE);
    expect(second).toMatchObject({ totalItems: 55, totalPages: 2 });
  });

  it("are one empty page when there is nothing", async () => {
    expect(await listFollowUpsQuery({ page: "3" })).toStrictEqual({
      items: [],
      totalItems: 0,
      totalPages: 0,
      currentPage: 1,
      pageSize: 50,
    });
  });
});

describe("the filters of the list", () => {
  it("by the assignee are mine, everyone, nobody and one person", async () => {
    await seed("2027-03-01", { companyId: northwind });
    await seed("2027-03-02", { personId: anna });
    await seed("2027-03-03", { ...parties, assigneeId: world.olga.id });
    await seed("2027-03-04", { companyId: northwind, assigneeId: null });
    await seed("2027-03-05", { personId: anna, assigneeId: null });
    await seed("2027-03-06", { ...parties, assigneeId: null });
    const mine = ["2027-03-01", "2027-03-02"];

    for (const input of [
      undefined,
      {},
      { assignee: "mine" },
      { assignee: "somebody" },
      { assignee: ["everyone", "nobody"] },
      { assignee: world.marek.id },
    ]) {
      expect(await daysOf(input)).toEqual(mine);
    }
    expect(await daysOf({ assignee: world.olga.id })).toEqual(["2027-03-03"]);
    expect(await daysOf({ assignee: "nobody" })).toEqual([
      "2027-03-04",
      "2027-03-05",
      "2027-03-06",
    ]);
    expect(await daysOf({ assignee: "everyone" })).toEqual([
      "2027-03-01",
      "2027-03-02",
      "2027-03-03",
      "2027-03-04",
      "2027-03-05",
      "2027-03-06",
    ]);

    await signInAs(world.olga, world.orgA);

    expect(await daysOf({ assignee: "mine" })).toEqual(["2027-03-03"]);
  });

  it("find the follow-ups of a person who left the organization", async () => {
    const id = await seed(DAY, { ...parties, assigneeId: world.olga.id });
    await leaveOrganization(world.olga, world.orgA);

    expect(await idsOf({ assignee: world.olga.id })).toEqual([id]);
    expect(await idsOf({ assignee: "nobody" })).toEqual([]);
  });

  it("by the reason are one reason, no reason and all", async () => {
    const quoteSent = await seedReason(world.orgA, "Quote sent");
    const noAnswer = await seedReason(world.orgA, "No answer");
    await seed("2027-03-01", { companyId: northwind, reasonId: quoteSent });
    await seed("2027-03-02", { personId: anna, reasonId: noAnswer });
    await seed("2027-03-03", { ...parties, reasonId: quoteSent });
    await seed("2027-03-04", { companyId: northwind });
    await seed("2027-03-05", { ...parties });

    expect(await daysOf({ reason: quoteSent })).toEqual([
      "2027-03-01",
      "2027-03-03",
    ]);
    expect(await daysOf({ reason: noAnswer })).toEqual(["2027-03-02"]);
    expect(await daysOf({ reason: "none" })).toEqual([
      "2027-03-04",
      "2027-03-05",
    ]);
    for (const input of [{}, { reason: "Quote sent" }]) {
      expect(await daysOf(input)).toEqual([
        "2027-03-01",
        "2027-03-02",
        "2027-03-03",
        "2027-03-04",
        "2027-03-05",
      ]);
    }
  });

  it("by the state use the day in the timezone of the organization", async () => {
    await seed("2027-02-28", { companyId: northwind });
    await seed("2027-03-01", { personId: anna });
    await seed("2027-03-02", { ...parties });
    await seed("2027-03-03", { companyId: northwind });
    await seed("2027-03-04", { personId: anna });
    const statesOf = async () =>
      (await listFollowUpsQuery({})).items.map(({ state }) => state);

    expect(await daysOf({ state: "overdue" })).toEqual([
      "2027-02-28",
      "2027-03-01",
    ]);
    expect(await daysOf({ state: "today" })).toEqual(["2027-03-02"]);
    expect(await daysOf({ state: "later" })).toEqual([
      "2027-03-03",
      "2027-03-04",
    ]);
    expect(await statesOf()).toEqual([
      "overdue",
      "overdue",
      "today",
      "later",
      "later",
    ]);

    await setTimezone(world.orgA, "America/New_York");

    expect(await daysOf({ state: "overdue" })).toEqual(["2027-02-28"]);
    expect(await daysOf({ state: "today" })).toEqual(["2027-03-01"]);
    expect(await daysOf({ state: "later" })).toEqual([
      "2027-03-02",
      "2027-03-03",
      "2027-03-04",
    ]);
    expect(await statesOf()).toEqual([
      "overdue",
      "today",
      "later",
      "later",
      "later",
    ]);
  });

  it("work together", async () => {
    const reasonId = await seedReason(world.orgA, "Quote sent");
    const today = "2027-03-02";
    const assigneeId = world.olga.id;
    const wanted = await seed(today, { ...parties, reasonId, assigneeId });
    await seed(today, { ...parties, reasonId });
    await seed(today, { ...parties, assigneeId });
    await seed("2027-03-01", { ...parties, reasonId, assigneeId });
    await seed("2027-03-03", { ...parties, reasonId, assigneeId });

    expect(
      await idsOf({ assignee: assigneeId, reason: reasonId, state: "today" }),
    ).toEqual([wanted]);
  });
});

describe("a follow-up that is not on the list", () => {
  it("is a closed one", async () => {
    await seed(DAY, { companyId: northwind, ...CLOSED });
    await seed(DAY, { personId: anna, ...CLOSED });
    await seed(DAY, { ...parties, closedAt: SAVED_AT, outcome: "cancelled" });

    expect(await idsOf({ assignee: "everyone" })).toEqual([]);
  });

  it("is one of an archived company or person, until the restore", async () => {
    const archivedAt = SAVED_AT;
    const old = await seedCompany(world.orgA, "Old", { archivedAt });
    const ewa = await seedPerson(world.orgA, { firstName: "Ewa", archivedAt });
    const erased = await seedPerson(world.orgA, ERASED);
    await seed("2027-03-01", { companyId: old });
    await seed("2027-03-02", { companyId: old, personId: anna });
    await seed("2027-03-03", { personId: ewa });
    await seed("2027-03-04", { companyId: northwind, personId: ewa });
    await seed("2027-03-05", { companyId: old, personId: ewa });
    await seed("2027-03-06", { companyId: northwind, personId: erased });

    expect(await daysOf({ assignee: "everyone" })).toEqual([]);

    await signInAs(world.olga, world.orgA);
    expect(
      await restoreCompanyCommand({ recordId: old, reason: "Back" }),
    ).toMatchObject({ success: true });
    expect(await daysOf({ assignee: "everyone" })).toEqual([
      "2027-03-01",
      "2027-03-02",
    ]);

    expect(
      await restorePersonCommand({ recordId: ewa, reason: "Back" }),
    ).toMatchObject({ success: true });
    expect(await daysOf({ assignee: "everyone" })).toEqual([
      "2027-03-01",
      "2027-03-02",
      "2027-03-03",
      "2027-03-04",
      "2027-03-05",
    ]);
  });

  it("is one of another organization, also assigned to the same person", async () => {
    const reasonId = await seedReason(world.orgB, "Foreign");
    const companyId = await seedCompany(world.orgB, "Foreign");
    const personId = await seedPerson(world.orgB, ANNA);
    const own = await seed(DAY, { companyId: northwind });
    const seedForeign = (assigneeId: string | null, fields: object) =>
      seedFollowUp(world.orgB, DAY, { assigneeId, reasonId, ...fields });
    const foreign = [
      await seedForeign(world.marek.id, { companyId }),
      await seedForeign(world.celina.id, { personId }),
      await seedForeign(null, { companyId, personId }),
    ];

    for (const input of [{}, { assignee: "everyone" }]) {
      expect(await idsOf(input)).toEqual([own]);
    }
    for (const input of [
      { assignee: "nobody" },
      { assignee: world.celina.id },
      { assignee: UNKNOWN_ID },
      { assignee: "everyone", reason: reasonId },
      { assignee: "everyone", reason: UNKNOWN_ID },
    ]) {
      expect(await idsOf(input)).toEqual([]);
    }

    await signInAs(world.celina, world.orgB);

    expect((await idsOf({ assignee: "everyone" })).toSorted()).toEqual(
      foreign.toSorted(),
    );
    expect(await idsOf({})).toEqual([foreign[1]]);
  });
});

it("a visitor without a session is sent to the sign-in page", async () => {
  await seed(DAY, { companyId: northwind });
  signOut();

  await expect(listFollowUpsQuery({})).rejects.toMatchObject(
    REDIRECT_TO_SIGN_IN,
  );
});
