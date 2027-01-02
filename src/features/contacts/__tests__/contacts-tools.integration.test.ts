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

import {
  callAs,
  readsOf,
  statementsOf,
} from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  createWorld,
  NOW,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  daysOfFollowUps,
  listFollowUps,
  namesOfCompanies,
  readCompany,
  readPerson,
  searchCompanies,
} from "./contacts-tools-fixture";
import {
  CLOSED,
  LATE_EVENING,
  seedFollowUp,
  seedReason,
  setTimezone,
} from "./follow-ups-fixture";
import {
  ADDRESS,
  ANNA,
  ERASED,
  linkPerson,
  seedGroup,
  seedPerson,
} from "./people-fixture";

const ID_1 = "0190a000-0000-7000-8000-000000000001";
const ID_2 = "0190a000-0000-7000-8000-000000000002";
const ID_3 = "0190a000-0000-7000-8000-000000000003";
const ID_4 = "0190a000-0000-7000-8000-000000000004";
const ID_5 = "0190a000-0000-7000-8000-000000000005";

const NOT_IDS = ["", "Acme", "1", "' OR 1=1 --", `${UNKNOWN_ID}0`];

let world: World;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the tool that searches companies", () => {
  it("finds a part of the name in any letter case, and gives only four fields", async () => {
    const group = await seedGroup(world.orgA, "Wholesale");
    const acme = await seedCompany(world.orgA, "Acme", {
      city: "Gdynia",
      groupId: group,
      email: "office@acme.example",
      phone: "555100",
    });
    await seedCompany(world.orgA, "Beta");

    expect(await searchCompanies({ search: "acm" })).toStrictEqual({
      items: [
        { id: acme, name: "Acme", city: "Gdynia", groupName: "Wholesale" },
      ],
      hasMore: false,
    });
  });

  it("gives null for a missing city and group", async () => {
    const beta = await seedCompany(world.orgA, "Beta");

    expect(await searchCompanies()).toStrictEqual({
      items: [{ id: beta, name: "Beta", city: null, groupName: null }],
      hasMore: false,
    });
  });

  it.each([
    ["the number", "98765"],
    ["the city", "sopot"],
    ["the email", "HELLO@"],
  ])("finds a company by %s", async (_field, search) => {
    await seedCompany(world.orgA, "Acme", {
      identifierType: "pl-nip",
      identifierValue: "1198765432",
      city: "Sopot",
      email: "hello@acme.example",
    });
    await seedCompany(world.orgA, "Beta", { city: "Gdynia" });

    expect(await namesOfCompanies({ search })).toEqual(["Acme"]);
  });

  it("reads a percent sign as text", async () => {
    await seedCompany(world.orgA, "Wool 100%");
    await seedCompany(world.orgA, "Wool 1000");

    expect(await namesOfCompanies({ search: "100%" })).toEqual(["Wool 100%"]);
  });

  it("gives an empty page when nothing matches", async () => {
    await seedCompany(world.orgA, "Acme");

    expect(await searchCompanies({ search: "zzz" })).toStrictEqual({
      items: [],
      hasMore: false,
    });
  });

  it("leaves out archived companies and companies of another organization", async () => {
    await seedCompany(world.orgA, "Acme");
    await seedCompany(world.orgA, "Acme old", { archivedAt: SAVED_AT });
    await seedCompany(world.orgB, "Acme B");

    expect(await namesOfCompanies()).toEqual(["Acme"]);
    expect(await namesOfCompanies({ search: "acme" })).toEqual(["Acme"]);
  });

  it("gives two of three and says that there is more, then the third", async () => {
    await seedCompany(world.orgA, "Cargo");
    await seedCompany(world.orgA, "Acme");
    await seedCompany(world.orgA, "Beta");

    const first = await searchCompanies({ limit: 2 });
    const second = await searchCompanies({ limit: 2, offset: 2 });

    expect(first.items.map(({ name }) => name)).toEqual(["Acme", "Beta"]);
    expect(first.hasMore).toBe(true);
    expect(second.items.map(({ name }) => name)).toEqual(["Cargo"]);
    expect(second.hasMore).toBe(false);
  });

  it("says that there is no more when the page is exactly full", async () => {
    await seedCompany(world.orgA, "Acme");
    await seedCompany(world.orgA, "Beta");

    const { items, hasMore } = await searchCompanies({ limit: 2 });

    expect(items).toHaveLength(2);
    expect(hasMore).toBe(false);
  });

  it("orders companies of one name by id, without a repeat or a gap across pages", async () => {
    for (const id of [ID_4, ID_1, ID_5, ID_3, ID_2]) {
      await seedCompany(world.orgA, "Same", { id });
    }
    const idsFrom = async (offset: number) =>
      (await searchCompanies({ limit: 2, offset })).items.map(({ id }) => id);

    expect(await idsFrom(0)).toEqual([ID_1, ID_2]);
    expect(await idsFrom(2)).toEqual([ID_3, ID_4]);
    expect(await idsFrom(4)).toEqual([ID_5]);
  });

  it("names the id last in the order of the database", async () => {
    const statements = await statementsOf(() => searchCompanies());

    expect(
      readsOf("contact_companies", statements).map(({ text }) => text),
    ).toContainEqual(
      expect.stringMatching(/ORDER BY [^,]*"name" ASC, [^,]*"id" ASC/i),
    );
  });
});

describe("the tool that reads a company", () => {
  it("gives exactly the fields of the contract, and people with a name and a job title only", async () => {
    const group = await seedGroup(world.orgA, "Wholesale");
    const id = await seedCompany(world.orgA, "Acme", {
      identifierType: "pl-nip",
      identifierValue: "1198765432",
      street: "Lipowa 5",
      postalCode: "81-001",
      city: "Gdynia",
      country: "PL",
      email: "office@acme.example",
      phone: "555100",
      website: "https://acme.example",
      emailDomain: "acme.example",
      groupId: group,
      ownerId: world.olga.id,
    });
    const nowak = await seedPerson(world.orgA, { ...ANNA, ...ADDRESS });
    const adamska = await seedPerson(world.orgA, { lastName: "Adamska" });
    await linkPerson(world.orgA, id, nowak, "Buyer");
    await linkPerson(world.orgA, id, adamska);

    expect(await readCompany(id)).toStrictEqual({
      company: {
        id,
        name: "Acme",
        number: "1198765432",
        street: "Lipowa 5",
        postalCode: "81-001",
        city: "Gdynia",
        country: "PL",
        email: "office@acme.example",
        phone: "555100",
        website: "https://acme.example",
        groupName: "Wholesale",
        ownerName: "olga",
        people: [
          { id: adamska, name: "Adamska", jobTitle: null },
          { id: nowak, name: "Anna Nowak", jobTitle: "Buyer" },
        ],
      },
    });
  });

  it("gives null for everything that a company does not have", async () => {
    const id = await seedCompany(world.orgA, "Acme");

    expect(await readCompany(id)).toStrictEqual({
      company: {
        id,
        name: "Acme",
        number: null,
        street: null,
        postalCode: null,
        city: null,
        country: null,
        email: null,
        phone: null,
        website: null,
        groupName: null,
        ownerName: null,
        people: [],
      },
    });
  });

  it("leaves out archived people and people whose data was removed", async () => {
    const id = await seedCompany(world.orgA, "Acme");
    const archived = await seedPerson(world.orgA, {
      lastName: "Old",
      archivedAt: SAVED_AT,
    });
    const erased = await seedPerson(world.orgA, ERASED);
    const active = await seedPerson(world.orgA, { lastName: "Nowak" });
    await linkPerson(world.orgA, id, archived);
    await linkPerson(world.orgA, id, erased);
    await linkPerson(world.orgA, id, active);

    expect((await readCompany(id)).company?.people).toStrictEqual([
      { id: active, name: "Nowak", jobTitle: null },
    ]);
  });

  it("gives null for an archived, an unknown and a foreign company alike", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });
    const foreign = await seedCompany(world.orgB, "Foreign");

    for (const id of [archived, UNKNOWN_ID, foreign]) {
      expect(await readCompany(id)).toStrictEqual({ company: null });
    }
  });

  it.each(NOT_IDS)("gives null for the text %j", async (text) => {
    expect(await readCompany(text)).toStrictEqual({ company: null });
  });
});

describe("the tool that reads a person", () => {
  it("gives exactly the name, the email, the phone and the companies", async () => {
    const id = await seedPerson(world.orgA, { ...ANNA, ...ADDRESS });
    const beta = await seedCompany(world.orgA, "Beta", {
      primaryPersonId: id,
    });
    const acme = await seedCompany(world.orgA, "Acme");
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });
    await linkPerson(world.orgA, beta, id, "Buyer");
    await linkPerson(world.orgA, acme, id);
    await linkPerson(world.orgA, archived, id, "Director");

    expect(await readPerson(id)).toStrictEqual({
      person: {
        id,
        name: "Anna Nowak",
        email: "anna@northwind.example",
        phone: "555100",
        companies: [
          { id: acme, name: "Acme", jobTitle: null },
          { id: beta, name: "Beta", jobTitle: "Buyer" },
        ],
      },
    });
  });

  it("gives null for a missing email and phone, and no companies", async () => {
    const id = await seedPerson(world.orgA, { lastName: "Nowak" });

    expect(await readPerson(id)).toStrictEqual({
      person: { id, name: "Nowak", email: null, phone: null, companies: [] },
    });
  });

  it("gives null for an archived, an erased, an unknown and a foreign person alike", async () => {
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
    });
    const erased = await seedPerson(world.orgA, ERASED);
    const foreign = await seedPerson(world.orgB, ANNA);

    for (const id of [archived, erased, UNKNOWN_ID, foreign]) {
      expect(await readPerson(id)).toStrictEqual({ person: null });
    }
  });

  it("gives null for a person whose data was removed, also when the record is not archived", async () => {
    const erased = await seedPerson(world.orgA, {
      ...ERASED,
      archivedAt: null,
    });

    expect(await readPerson(erased)).toStrictEqual({ person: null });
  });

  it.each(NOT_IDS)("gives null for the text %j", async (text) => {
    expect(await readPerson(text)).toStrictEqual({ person: null });
  });
});

describe("the tool that lists follow-ups", () => {
  let acme: string;
  let anna: string;

  beforeEach(async () => {
    acme = await seedCompany(world.orgA, "Acme", { phone: "555200" });
    anna = await seedPerson(world.orgA, ANNA);
  });

  it("gives the day, the customer, the reason and the person in charge, without the note or the phone", async () => {
    const reasonId = await seedReason(world.orgA, "Quote sent");
    const both = await seedFollowUp(world.orgA, "2027-03-05", {
      companyId: acme,
      personId: anna,
      reasonId,
      assigneeId: world.olga.id,
      createdById: world.marek.id,
      note: "secret note",
    });
    const ofCompany = await seedFollowUp(world.orgA, "2027-03-06", {
      companyId: acme,
    });
    const ofPerson = await seedFollowUp(world.orgA, "2027-03-07", {
      personId: anna,
    });

    expect(await listFollowUps()).toStrictEqual({
      items: [
        {
          id: both,
          dueOn: "2027-03-05",
          customer: "Anna Nowak, Acme",
          reason: "Quote sent",
          assigneeName: "olga",
        },
        {
          id: ofCompany,
          dueOn: "2027-03-06",
          customer: "Acme",
          reason: null,
          assigneeName: null,
        },
        {
          id: ofPerson,
          dueOn: "2027-03-07",
          customer: "Anna Nowak",
          reason: null,
          assigneeName: null,
        },
      ],
      hasMore: false,
    });
  });

  it("names only the company when the person has no name", async () => {
    const nameless = await seedPerson(world.orgA, {
      email: "someone@acme.example",
    });
    await seedFollowUp(world.orgA, "2027-03-05", {
      companyId: acme,
      personId: nameless,
    });

    expect((await listFollowUps()).items).toMatchObject([{ customer: "Acme" }]);
  });

  it("finds one for yesterday as overdue only, and never a closed one", async () => {
    await seedFollowUp(world.orgA, "2027-02-28", { companyId: acme });
    await seedFollowUp(world.orgA, "2027-03-01", { companyId: acme });
    await seedFollowUp(world.orgA, "2027-03-02", { companyId: acme });
    for (const day of ["2027-02-27", "2027-03-01", "2027-03-03"]) {
      await seedFollowUp(world.orgA, day, { companyId: acme, ...CLOSED });
    }

    expect(await daysOfFollowUps({ state: "overdue" })).toEqual(["2027-02-28"]);
    expect(await daysOfFollowUps({ state: "today" })).toEqual(["2027-03-01"]);
    expect(await daysOfFollowUps({ state: "later" })).toEqual(["2027-03-02"]);
    expect(await daysOfFollowUps()).toEqual([
      "2027-02-28",
      "2027-03-01",
      "2027-03-02",
    ]);
  });

  it("counts today in the timezone of the organization, not in UTC", async () => {
    vi.setSystemTime(LATE_EVENING);
    await setTimezone(world.orgA, "Europe/Warsaw");
    await seedFollowUp(world.orgA, "2027-03-01", { companyId: acme });
    await seedFollowUp(world.orgA, "2027-03-02", { companyId: acme });
    await seedFollowUp(world.orgA, "2027-03-03", { companyId: acme });

    expect(await daysOfFollowUps({ state: "overdue" })).toEqual(["2027-03-01"]);
    expect(await daysOfFollowUps({ state: "today" })).toEqual(["2027-03-02"]);
    expect(await daysOfFollowUps({ state: "later" })).toEqual(["2027-03-03"]);
  });

  it("gives only own ones with mine, and everyone's without it", async () => {
    const seed = (day: string, assigneeId: string | null) =>
      seedFollowUp(world.orgA, day, { companyId: acme, assigneeId });
    await seed("2027-03-05", world.marek.id);
    await seed("2027-03-06", world.olga.id);
    await seed("2027-03-07", null);

    expect(await daysOfFollowUps({ mine: true })).toEqual(["2027-03-05"]);
    for (const input of [{}, { mine: false }]) {
      expect(await daysOfFollowUps(input)).toEqual([
        "2027-03-05",
        "2027-03-06",
        "2027-03-07",
      ]);
    }
    expect(await daysOfFollowUps({ mine: true, state: "overdue" })).toEqual([]);
  });

  it("goes by day across companies and people, and by id on one day, without a repeat or a gap", async () => {
    const rows: [string, string, object][] = [
      [ID_5, "2027-03-02", { companyId: acme }],
      [ID_3, "2027-03-03", { personId: anna }],
      [ID_1, "2027-03-03", { companyId: acme }],
      [ID_2, "2027-03-03", { companyId: acme, personId: anna }],
      [ID_4, "2027-03-01", { personId: anna }],
    ];
    for (const [id, day, parties] of rows) {
      await seedFollowUp(world.orgA, day, { id, ...parties });
    }
    const pageFrom = async (offset: number) => {
      const { items, hasMore } = await listFollowUps({ limit: 2, offset });
      return [items.map(({ id }) => id), hasMore];
    };

    expect(await pageFrom(0)).toEqual([[ID_4, ID_5], true]);
    expect(await pageFrom(2)).toEqual([[ID_1, ID_2], true]);
    expect(await pageFrom(4)).toEqual([[ID_3], false]);
    expect(await pageFrom(3)).toEqual([[ID_2, ID_3], false]);
  });

  it("leaves out those of archived customers and of another organization", async () => {
    const archivedCompany = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });
    const archivedPerson = await seedPerson(world.orgA, {
      lastName: "Old",
      archivedAt: SAVED_AT,
    });
    const foreign = await seedCompany(world.orgB, "Foreign");
    await seedFollowUp(world.orgA, "2027-03-02", {
      companyId: archivedCompany,
    });
    await seedFollowUp(world.orgA, "2027-03-03", { personId: archivedPerson });
    await seedFollowUp(world.orgB, "2027-03-04", {
      companyId: foreign,
      assigneeId: world.marek.id,
    });
    await seedFollowUp(world.orgA, "2027-03-05", { companyId: acme });

    expect(await daysOfFollowUps()).toEqual(["2027-03-05"]);
    expect(await daysOfFollowUps({ mine: true })).toEqual([]);
  });
});

describe("the tools of contacts called by an AI app", () => {
  it("answer for the organization and the user of the token", async () => {
    signOut();
    const acme = await seedCompany(world.orgA, "Acme");
    await seedCompany(world.orgB, "Foreign");
    const anna = await seedPerson(world.orgA, { lastName: "Nowak" });
    const mine = await seedFollowUp(world.orgA, "2027-03-05", {
      companyId: acme,
      assigneeId: world.marek.id,
    });
    await seedFollowUp(world.orgA, "2027-03-06", {
      companyId: acme,
      assigneeId: world.olga.id,
    });
    const marek = { userId: world.marek.id, organizationId: world.orgA };
    const celina = { userId: world.celina.id, organizationId: world.orgB };

    expect(await callAs(marek, "contacts.search-companies")).toEqual({
      items: [{ id: acme, name: "Acme", city: null, groupName: null }],
      hasMore: false,
    });
    expect(
      await callAs(marek, "contacts.list-follow-ups", { mine: true }),
    ).toMatchObject({ items: [{ id: mine }], hasMore: false });
    expect(
      await callAs(marek, "contacts.get-company", { id: acme }),
    ).toMatchObject({ company: { name: "Acme" } });
    expect(
      await callAs(marek, "contacts.get-person", { id: anna }),
    ).toMatchObject({ person: { name: "Nowak" } });
    expect(await callAs(celina, "contacts.get-company", { id: acme })).toEqual({
      company: null,
    });
    expect(await callAs(celina, "contacts.get-person", { id: anna })).toEqual({
      person: null,
    });
    expect(await callAs(celina, "contacts.list-follow-ups")).toEqual({
      items: [],
      hasMore: false,
    });
  });
});

describe("a visitor without a session", () => {
  it("is refused by every tool of contacts", async () => {
    signOut();

    for (const ask of [
      () => searchCompanies(),
      () => readCompany(UNKNOWN_ID),
      () => readCompany("not an id"),
      () => readPerson(UNKNOWN_ID),
      () => readPerson("not an id"),
      () => listFollowUps(),
    ]) {
      await expect(ask()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    }
  });
});
