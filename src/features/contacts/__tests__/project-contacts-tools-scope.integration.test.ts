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

// WHY: a project that shows a person only own companies and their people changes these two definitions.
vi.mock("../services/company-scope", async () => {
  const { defineDataScope } = await import("@/shared/lib/auth/data-scope");
  return {
    companyScope: defineDataScope({
      model: "Company",
      everyRecord: "contacts.archive",
      own: ({ userId }) => ({ ownerId: userId }),
    }),
  };
});
vi.mock("../services/person-scope", async () => {
  const { defineDataScope } = await import("@/shared/lib/auth/data-scope");
  return {
    personScope: defineDataScope({
      model: "Person",
      everyRecord: "contacts.archive",
      own: ({ userId }) => ({
        companies: { some: { company: { ownerId: userId } } },
      }),
    }),
  };
});

import { prisma } from "@/shared/lib/prisma";
import {
  createWorld,
  NOW,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import {
  daysOfFollowUps,
  namesOfCompanies,
  readCompany,
  readPerson,
} from "./contacts-tools-fixture";
import { seedFollowUp } from "./follow-ups-fixture";
import { linkPerson, seedPerson } from "./people-fixture";

let world: World;
let ownCompany: string;
let companyOfOlga: string;
let ownPerson: string;
let personOfOlga: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  const { orgA, marek, olga } = world;
  ownCompany = await seedCompany(orgA, "Own", { ownerId: marek.id });
  companyOfOlga = await seedCompany(orgA, "Of Olga", { ownerId: olga.id });
  ownPerson = await seedPerson(orgA, { lastName: "Own" });
  personOfOlga = await seedPerson(orgA, { lastName: "Of Olga" });
  await linkPerson(orgA, ownCompany, ownPerson, "Buyer");
  await linkPerson(orgA, companyOfOlga, ownPerson, "Adviser");
  await linkPerson(orgA, companyOfOlga, personOfOlga);
  const seed = (dueOn: string, parties: object) =>
    seedFollowUp(orgA, dueOn, { ...parties, assigneeId: marek.id });
  await seed("2027-03-02", { companyId: ownCompany });
  await seed("2027-03-03", { companyId: companyOfOlga });
  await seed("2027-03-04", { personId: ownPerson });
  await seed("2027-03-05", { personId: personOfOlga });
  await seed("2027-03-06", { companyId: companyOfOlga, personId: ownPerson });
  await signInAs(marek, orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a member who may see only own companies", () => {
  it("finds only own companies", async () => {
    expect(await namesOfCompanies()).toEqual(["Own"]);
    expect(await namesOfCompanies({ search: "o" })).toEqual(["Own"]);
  });

  it("reads an own company, and gets null for one of another member", async () => {
    expect(await readCompany(ownCompany)).toMatchObject({
      company: {
        name: "Own",
        people: [{ id: ownPerson, name: "Own", jobTitle: "Buyer" }],
      },
    });
    expect(await readCompany(companyOfOlga)).toStrictEqual({ company: null });
  });

  it("reads a person of an own company without the name of a hidden company", async () => {
    expect((await readPerson(ownPerson)).person?.companies).toStrictEqual([
      { id: ownCompany, name: "Own", jobTitle: "Buyer" },
    ]);
    expect(await readPerson(personOfOlga)).toStrictEqual({ person: null });
  });

  it("lists only follow-ups without a hidden customer, also among own ones", async () => {
    for (const input of [{}, { mine: true }, { state: "later" }]) {
      expect(await daysOfFollowUps(input)).toEqual([
        "2027-03-02",
        "2027-03-04",
      ]);
    }
  });
});

describe("an owner of the same organization", () => {
  it("gets every record from every tool", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await namesOfCompanies()).toEqual(["Of Olga", "Own"]);
    expect(await readCompany(ownCompany)).toMatchObject({
      company: { name: "Own" },
    });
    expect(await readPerson(personOfOlga)).toMatchObject({
      person: { name: "Of Olga" },
    });
    expect(await daysOfFollowUps()).toEqual([
      "2027-03-02",
      "2027-03-03",
      "2027-03-04",
      "2027-03-05",
      "2027-03-06",
    ]);
  });
});
