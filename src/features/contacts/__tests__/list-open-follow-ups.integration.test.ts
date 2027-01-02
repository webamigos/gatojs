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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { restoreCompanyCommand } from "../services/commands/restore-company-command";
import { restorePersonCommand } from "../services/commands/restore-person-command";
import { listOpenFollowUpsQuery } from "../services/queries/list-open-follow-ups-query";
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
  CLOSED,
  LATE_EVENING,
  seedFollowUp,
  seedReason,
  setTimezone,
} from "./follow-ups-fixture";
import { ANNA, ERASED, seedPerson } from "./people-fixture";

const FIRST = "0190a000-0000-7000-8000-000000000a01";
const SECOND = "0190a000-0000-7000-8000-000000000a02";
const THIRD = "0190a000-0000-7000-8000-000000000a03";

const THIRTY_DAYS = Array.from(
  { length: 30 },
  (_value, index) => `2027-04-${String(index + 1).padStart(2, "0")}`,
);
const TWENTY_FIVE_NUMBERS = Array.from({ length: 25 }, (_value, index) =>
  String(index + 1).padStart(2, "0"),
);
const FIRST_TWENTY = [
  "2027-04-01",
  "2027-04-02",
  "2027-04-03",
  "2027-04-04",
  "2027-04-05",
  "2027-04-06",
  "2027-04-07",
  "2027-04-08",
  "2027-04-09",
  "2027-04-10",
  "2027-04-11",
  "2027-04-12",
  "2027-04-13",
  "2027-04-14",
  "2027-04-15",
  "2027-04-16",
  "2027-04-17",
  "2027-04-18",
  "2027-04-19",
  "2027-04-20",
];

let world: World;
let northwind: string;
let contoso: string;
let anna: string;

const ofNorthwind = () => listOpenFollowUpsQuery({ companyId: northwind });
const ofAnna = () => listOpenFollowUpsQuery({ personId: anna });

const withBoth = () => ({ companyId: northwind, personId: anna });
const seed = (dueOn: string, fields: object) =>
  seedFollowUp(world.orgA, dueOn, fields);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: LATE_EVENING });
  world = await createWorld();
  await setTimezone(world.orgA, "Europe/Warsaw");
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  contoso = await seedCompany(world.orgA, "Contoso");
  anna = await seedPerson(world.orgA, ANNA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the open follow-ups of a company or a person", () => {
  it("have the names, the version and the state, and nothing else", async () => {
    const reason = await seedReason(world.orgA, "Quote sent");
    const id = await seed("2027-03-02", {
      companyId: northwind,
      personId: anna,
      reasonId: reason,
      note: "First line\nSecond line",
      assigneeId: world.olga.id,
    });
    const row = {
      id,
      version: "2027-03-01T09:00:00.000Z",
      dueOn: "2027-03-02",
      state: "today",
      note: "First line\nSecond line",
      reason: { id: reason, name: "Quote sent" },
      assignee: { id: world.olga.id, name: "olga" },
      company: { id: northwind, name: "Northwind" },
      person: { id: anna, name: "Anna Nowak" },
    };

    expect(await ofNorthwind()).toStrictEqual([row]);
    expect(await ofAnna()).toStrictEqual([row]);
  });

  it("have null for what is not there", async () => {
    const ofCompany = await seed("2027-03-03", { companyId: northwind });
    const ofPerson = await seed("2027-03-03", { personId: anna });
    const empty = {
      version: "2027-03-01T09:00:00.000Z",
      dueOn: "2027-03-03",
      state: "later",
      note: null,
      reason: null,
      assignee: null,
    };

    expect(await ofNorthwind()).toStrictEqual([
      {
        ...empty,
        id: ofCompany,
        company: { id: northwind, name: "Northwind" },
        person: null,
      },
    ]);
    expect(await ofAnna()).toStrictEqual([
      {
        ...empty,
        id: ofPerson,
        company: null,
        person: { id: anna, name: "Anna Nowak" },
      },
    ]);
  });

  it("keep the name of an assignee who left the organization", async () => {
    await seed("2027-03-03", {
      companyId: northwind,
      assigneeId: world.olga.id,
    });
    await leaveOrganization(world.olga, world.orgA);

    expect(await ofNorthwind()).toMatchObject([
      { assignee: { id: world.olga.id, name: "olga" } },
    ]);
  });

  it("have the state by the day in the timezone of the organization", async () => {
    for (const dueOn of ["2027-03-03", "2027-03-01", "2027-03-02"]) {
      await seed(dueOn, { companyId: northwind });
    }

    expect(await ofNorthwind()).toMatchObject([
      { dueOn: "2027-03-01", state: "overdue" },
      { dueOn: "2027-03-02", state: "today" },
      { dueOn: "2027-03-03", state: "later" },
    ]);

    await setTimezone(world.orgA, "America/New_York");

    expect(await ofNorthwind()).toMatchObject([
      { dueOn: "2027-03-01", state: "today" },
      { dueOn: "2027-03-02", state: "later" },
      { dueOn: "2027-03-03", state: "later" },
    ]);
  });

  it("are not the closed ones or those of somebody else", async () => {
    const own = await seed("2027-03-03", { companyId: northwind });
    await seed("2027-03-03", { companyId: northwind, ...CLOSED });
    await seed("2027-03-03", {
      companyId: northwind,
      closedAt: SAVED_AT,
      outcome: "cancelled",
    });
    await seed("2027-03-03", { companyId: contoso });
    await seed("2027-03-03", { companyId: contoso, personId: anna });

    expect((await ofNorthwind()).map(({ id }) => id)).toEqual([own]);
    expect(await ofAnna()).toMatchObject([{ company: { name: "Contoso" } }]);
  });
});

describe("the order and the number of open follow-ups", () => {
  it("is by the day and then by the id, also between rows with one and two parties", async () => {
    await seed("2027-03-10", { id: THIRD, companyId: northwind });
    await seed("2027-03-10", {
      id: SECOND,
      companyId: northwind,
      personId: anna,
    });
    await seed("2027-03-10", { id: FIRST, companyId: northwind });
    const early = await seed("2027-03-09", {
      companyId: northwind,
      personId: anna,
    });

    expect((await ofNorthwind()).map(({ id }) => id)).toEqual([
      early,
      FIRST,
      SECOND,
      THIRD,
    ]);
  });

  it.each([
    ["a company alone", ofNorthwind, () => ({ companyId: northwind })],
    ["a company with a person", ofNorthwind, () => withBoth()],
    [
      "a company, every second one with a person",
      ofNorthwind,
      (index: number) =>
        index % 2 === 0 ? withBoth() : { companyId: northwind },
    ],
    ["a person alone", ofAnna, () => ({ personId: anna })],
    [
      "a person, every second one with a company",
      ofAnna,
      (index: number) => (index % 2 === 0 ? withBoth() : { personId: anna }),
    ],
  ])("is the 20 earliest of those about %s", async (_name, list, partiesOf) => {
    for (const [index, dueOn] of THIRTY_DAYS.toReversed().entries()) {
      await seed(dueOn, partiesOf(index));
    }

    expect((await list()).map(({ dueOn }) => dueOn)).toEqual(FIRST_TWENTY);
  });

  it("is the 20 first ids when more follow-ups have the same day", async () => {
    for (const number of TWENTY_FIVE_NUMBERS.toReversed()) {
      await seed("2027-03-10", {
        id: `0190a000-0000-7000-8000-000000000b${number}`,
        companyId: northwind,
      });
    }
    // WHY: with fresh statistics Postgres reads this small table without the index, which would
    // give the order of the ids also to a query that does not ask for it.
    await withoutTenantScope(
      "test statistics",
      () => prisma.$executeRaw`ANALYZE contact_follow_ups`,
    );

    expect((await ofNorthwind()).map(({ id }) => id.slice(-3))).toEqual([
      "b01",
      "b02",
      "b03",
      "b04",
      "b05",
      "b06",
      "b07",
      "b08",
      "b09",
      "b10",
      "b11",
      "b12",
      "b13",
      "b14",
      "b15",
      "b16",
      "b17",
      "b18",
      "b19",
      "b20",
    ]);
  });
});

describe("a follow-up about somebody who is archived", () => {
  it("is not returned for an archived company or person", async () => {
    await seed("2027-03-03", { companyId: northwind });
    await seed("2027-03-03", { personId: anna });
    const where = { organizationId: world.orgA };
    await prisma.company.updateMany({ where, data: { archivedAt: SAVED_AT } });
    await prisma.person.updateMany({ where, data: { archivedAt: SAVED_AT } });

    expect(await ofNorthwind()).toEqual([]);
    expect(await ofAnna()).toEqual([]);
  });

  it("is not returned for the other, active party, and is back after the restore", async () => {
    const archivedAt = SAVED_AT;
    const old = await seedCompany(world.orgA, "Old", { archivedAt });
    const ewa = await seedPerson(world.orgA, { firstName: "Ewa", archivedAt });
    const erased = await seedPerson(world.orgA, ERASED);
    const ofOld = await seed("2027-03-03", { companyId: old, personId: anna });
    const ofEwa = await seed("2027-03-03", {
      companyId: northwind,
      personId: ewa,
    });
    await seed("2027-03-03", { companyId: northwind, personId: erased });

    expect(await ofAnna()).toEqual([]);
    expect(await ofNorthwind()).toEqual([]);

    await signInAs(world.olga, world.orgA);
    expect(
      await restoreCompanyCommand({ recordId: old, reason: "Back" }),
    ).toMatchObject({ success: true });
    expect(
      await restorePersonCommand({ recordId: ewa, reason: "Back" }),
    ).toMatchObject({ success: true });

    expect(await ofAnna()).toMatchObject([{ id: ofOld }]);
    expect(await ofNorthwind()).toMatchObject([{ id: ofEwa }]);
  });
});

describe("the open follow-ups are none", () => {
  it("for a company or a person of another organization", async () => {
    const company = await seedCompany(world.orgB, "Foreign");
    const person = await seedPerson(world.orgB, ANNA);
    await seedFollowUp(world.orgB, "2027-03-03", {
      companyId: company,
      personId: person,
    });

    expect(await listOpenFollowUpsQuery({ companyId: company })).toEqual([]);
    expect(await listOpenFollowUpsQuery({ personId: person })).toEqual([]);

    await signInAs(world.celina, world.orgB);
    expect(await listOpenFollowUpsQuery({ companyId: company })).toHaveLength(
      1,
    );
  });

  it.each([UNKNOWN_ID, "northwind", ""])("for the id %j", async (id) => {
    await seed("2027-03-03", { companyId: northwind });

    expect(await listOpenFollowUpsQuery({ companyId: id })).toEqual([]);
    expect(await listOpenFollowUpsQuery({ personId: id })).toEqual([]);
  });

  it("and a visitor without a session is sent to the sign-in page", async () => {
    signOut();

    await expect(ofNorthwind()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
  });
});
