import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { getPersonQuery } from "../services/queries/get-person-query";
import { listCompanyPeopleQuery } from "../services/queries/list-company-people-query";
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
import { seedEntry } from "./entries-fixture";
import { ANNA, ERASED, linkPerson, seedPerson } from "./people-fixture";

const NOT_IDS = [UNKNOWN_ID, "new", "", undefined as unknown as string];

let world: World;

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("one person", () => {
  it("has the fields, the version and the companies with the job titles", async () => {
    const id = await seedPerson(world.orgA, ANNA);
    const other = await seedPerson(world.orgA, { firstName: "Ewa" });
    const northwind = await seedCompany(world.orgA, "Northwind", {
      primaryPersonId: id,
    });
    const contoso = await seedCompany(world.orgA, "Contoso", {
      primaryPersonId: other,
    });
    const fabrikam = await seedCompany(world.orgA, "Fabrikam");
    await linkPerson(world.orgA, northwind, id, "Accountant");
    await linkPerson(world.orgA, contoso, id);
    await linkPerson(world.orgA, contoso, other, "Director");
    await linkPerson(world.orgA, fabrikam, other);

    expect(await getPersonQuery(id)).toStrictEqual({
      id,
      version: "2027-03-01T09:00:00.000Z",
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@northwind.example",
      phone: "555100",
      street: null,
      postalCode: null,
      city: null,
      country: null,
      name: "Anna Nowak",
      companies: [
        { id: contoso, name: "Contoso", jobTitle: null, isPrimary: false },
        {
          id: northwind,
          name: "Northwind",
          jobTitle: "Accountant",
          isPrimary: true,
        },
      ],
      archivedAt: null,
      erasedAt: null,
      entryCount: 0,
    });
  });

  it("has the number of entries about the person, also those with a company", async () => {
    const anna = await seedPerson(world.orgA, ANNA);
    const ewa = await seedPerson(world.orgA, { firstName: "Ewa" });
    const foreign = await seedPerson(world.orgB, ANNA);
    const company = await seedCompany(world.orgA, "Northwind");
    await seedEntry(world.orgA, { personId: anna });
    await seedEntry(world.orgA, { personId: anna, companyId: company });
    await seedEntry(world.orgA, { companyId: company });
    await seedEntry(world.orgA, { personId: ewa });
    await seedEntry(world.orgB, { personId: foreign });

    expect(await getPersonQuery(anna)).toMatchObject({ entryCount: 2 });
    expect(await getPersonQuery(ewa)).toMatchObject({ entryCount: 1 });
  });

  it("is shown from the archive", async () => {
    const id = await seedPerson(world.orgA, { ...ANNA, archivedAt: SAVED_AT });

    expect(await getPersonQuery(id)).toMatchObject({
      name: "Anna Nowak",
      archivedAt: new Date("2027-03-01T09:00:00.000Z"),
      erasedAt: null,
    });
  });

  it("is shown without data after the removal", async () => {
    const id = await seedPerson(world.orgA, ERASED);

    expect(await getPersonQuery(id)).toStrictEqual({
      id,
      version: "2027-03-01T09:00:00.000Z",
      firstName: null,
      lastName: null,
      email: null,
      phone: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      name: null,
      companies: [],
      archivedAt: new Date("2027-03-01T09:00:00.000Z"),
      erasedAt: new Date("2027-03-01T09:00:00.000Z"),
      entryCount: 0,
    });
  });

  it("is not there when foreign, active or archived", async () => {
    const foreign = await seedPerson(world.orgB, ANNA);
    const old = await seedPerson(world.orgB, { ...ANNA, archivedAt: SAVED_AT });

    expect(await getPersonQuery(foreign)).toBeNull();
    expect(await getPersonQuery(old)).toBeNull();
  });

  it.each(NOT_IDS)("is not there for the id %j", async (id) => {
    await seedPerson(world.orgA, ANNA);

    expect(await getPersonQuery(id)).toBeNull();
  });
});

describe("the people of a company", () => {
  it("are the active ones by last name, with the job title and the main one", async () => {
    const zofia = await seedPerson(world.orgA, {
      firstName: "Zofia",
      lastName: "Nowak",
    });
    const beata = await seedPerson(world.orgA, { firstName: "Beata" });
    const anna = await seedPerson(world.orgA, ANNA);
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
    });
    await seedPerson(world.orgA, { lastName: "Not linked" });
    const company = await seedCompany(world.orgA, "Northwind", {
      primaryPersonId: anna,
    });
    const other = await seedCompany(world.orgA, "Contoso", {
      primaryPersonId: zofia,
    });
    for (const person of [zofia, beata, archived]) {
      await linkPerson(world.orgA, company, person);
    }
    await linkPerson(world.orgA, company, anna, "Accountant");
    await linkPerson(world.orgA, other, zofia, "Director");

    expect(await listCompanyPeopleQuery(company)).toStrictEqual([
      {
        id: anna,
        name: "Anna Nowak",
        email: "anna@northwind.example",
        phone: "555100",
        jobTitle: "Accountant",
        isPrimary: true,
      },
      {
        id: zofia,
        name: "Zofia Nowak",
        email: null,
        phone: null,
        jobTitle: null,
        isPrimary: false,
      },
      {
        id: beata,
        name: "Beata",
        email: null,
        phone: null,
        jobTitle: null,
        isPrimary: false,
      },
    ]);
    expect(await listCompanyPeopleQuery(other)).toMatchObject([
      { id: zofia, jobTitle: "Director", isPrimary: true },
    ]);
  });

  it("are none for a foreign company, and its own organization sees them", async () => {
    const company = await seedCompany(world.orgB, "Foreign");
    const person = await seedPerson(world.orgB, ANNA);
    await linkPerson(world.orgB, company, person);

    expect(await listCompanyPeopleQuery(company)).toEqual([]);

    await signInAs(world.celina, world.orgB);

    expect(await listCompanyPeopleQuery(company)).toMatchObject([
      { id: person },
    ]);
  });

  it.each(NOT_IDS)("are none for the id %j", async (id) => {
    const company = await seedCompany(world.orgA, "Northwind");
    await linkPerson(world.orgA, company, await seedPerson(world.orgA, ANNA));

    expect(await listCompanyPeopleQuery(id)).toEqual([]);
  });
});

describe("a visitor without a session", () => {
  it("sees no person", async () => {
    const id = await seedPerson(world.orgA, ANNA);
    const company = await seedCompany(world.orgA, "Northwind");
    signOut();

    await expect(getPersonQuery(id)).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    await expect(listCompanyPeopleQuery(company)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});
