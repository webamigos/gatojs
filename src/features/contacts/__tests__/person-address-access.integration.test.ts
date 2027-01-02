import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: {
        permissions: {
          "contacts.view": ["owner", "admin"],
          "contacts.edit": ["owner", "admin"],
        },
      },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["contacts.view"],
      },
    },
  },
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

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { requirePerson } from "../api";
import { createPersonCommand } from "../services/commands/create-person-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { updatePersonCommand } from "../services/commands/update-person-command";
import { getPersonQuery } from "../services/queries/get-person-query";
import { listCompanyPeopleQuery } from "../services/queries/list-company-people-query";
import { listPeopleQuery } from "../services/queries/list-people-query";
import { searchPeopleQuery } from "../services/queries/search-people-query";
import {
  audits,
  CONFIRMATION_REQUIRED,
  createWorld,
  DENIED,
  forgetTraces,
  giveRole,
  NOT_FOUND,
  received,
  recordTraces,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  signOut,
  type World,
} from "./contacts-fixture";
import {
  ADDRESS,
  ANNA,
  contactsTables,
  linkPerson,
  seedPerson,
  storedPerson,
} from "./people-fixture";

let world: World;
let anna: string;
let foreign: string;

const add = (confirmation?: unknown) =>
  createPersonCommand({ ...ANNA, ...ADDRESS }, confirmation);

const move = (id: string, confirmation?: unknown) =>
  updatePersonCommand(
    { id, version: SAVED_VERSION, ...ANNA, ...ADDRESS, city: "Sopot" },
    confirmation,
  );

async function required(id: string) {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => requirePerson(tx, context, id)),
  );
}

async function expectNothingWritten(
  call: () => Promise<unknown>,
  answer: object,
): Promise<void> {
  const before = await contactsTables();

  expect(await call()).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  world = await createWorld();
  anna = await seedPerson(world.orgA, { ...ANNA, ...ADDRESS });
  foreign = await seedPerson(world.orgB, { ...ANNA, ...ADDRESS });
  await signInAs(world.olga, world.orgA);
  forgetTraces();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the address of a person that is read", () => {
  it("is in the data of the page", async () => {
    expect(await getPersonQuery(anna)).toStrictEqual({
      id: anna,
      version: "2027-03-01T09:00:00.000Z",
      name: "Anna Nowak",
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@northwind.example",
      phone: "555100",
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
      companies: [],
      archivedAt: null,
      erasedAt: null,
      entryCount: 0,
    });
  });

  it("is given to another module that points at the person", async () => {
    expect(await required(anna)).toStrictEqual({
      id: anna,
      name: "Anna Nowak",
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@northwind.example",
      phone: "555100",
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
    });
  });

  it("is not in the list, the search or the people of a company", async () => {
    const company = await seedCompany(world.orgA, "Northwind");
    await linkPerson(world.orgA, company, anna, "Accountant");

    const { items } = await listPeopleQuery({});

    expect(items).toStrictEqual([
      {
        id: anna,
        name: "Anna Nowak",
        email: "anna@northwind.example",
        phone: "555100",
        companies: [{ id: company, name: "Northwind" }],
      },
    ]);
    expect(await searchPeopleQuery("anna")).toStrictEqual({
      options: [{ value: anna, label: "Anna Nowak" }],
      hasMore: false,
    });
    expect(await listCompanyPeopleQuery(company)).toStrictEqual([
      {
        id: anna,
        name: "Anna Nowak",
        email: "anna@northwind.example",
        phone: "555100",
        jobTitle: "Accountant",
        isPrimary: false,
      },
    ]);
  });
});

describe("the address of a person of another organization", () => {
  it("is not read", async () => {
    expect(await getPersonQuery(foreign)).toBeNull();
    await expect(required(foreign)).rejects.toMatchObject({
      name: "DomainError",
      code: "contacts.person-not-found",
    });
  });

  it("is not changed", async () => {
    await expectNothingWritten(() => move(foreign), NOT_FOUND);
  });
});

describe("somebody who may not change people", () => {
  it.each(["member", "reader"])(
    "is denied as a %s, and the address stays",
    async (role) => {
      await giveRole(world.marek, world.orgA, role);
      await signInAs(world.marek, world.orgA);

      await expectNothingWritten(() => move(anna), DENIED);
      await expectNothingWritten(() => add(), DENIED);
    },
  );

  it("is sent to the sign-in page without a session", async () => {
    const before = await contactsTables();
    signOut();

    await expect(move(anna)).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    await expect(add()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);

    expect(await contactsTables()).toEqual(before);
  });
});

describe("the address of a person in service mode", () => {
  beforeEach(() => signInAs(world.support, world.orgA));

  it("is not written without the confirmation of this organization", async () => {
    const ofAnother = {
      serviceModeConfirmed: true,
      organizationId: world.orgB,
    };

    await expectNothingWritten(() => move(anna), CONFIRMATION_REQUIRED);
    await expectNothingWritten(
      () => move(anna, ofAnother),
      CONFIRMATION_REQUIRED,
    );
    await expectNothingWritten(() => add(), CONFIRMATION_REQUIRED);
    await expectNothingWritten(() => add(ofAnother), CONFIRMATION_REQUIRED);
  });

  it("is written with it", async () => {
    expect(
      await move(anna, {
        serviceModeConfirmed: true,
        organizationId: world.orgA,
      }),
    ).toEqual({ success: true });

    expect(await storedPerson(anna)).toMatchObject({
      street: "Lipowa 5",
      city: "Sopot",
    });
  });
});

describe("removing the personal data", () => {
  it("empties the address and puts it in no event or log", async () => {
    const other = await seedPerson(world.orgA, {
      lastName: "Lis",
      street: "Nowa 1",
      postalCode: "10115",
      city: "Berlin",
      country: "DE",
    });

    expect(await erasePersonCommand({ id: anna, typedName: "Nowak" })).toEqual({
      success: true,
    });

    expect(await storedPerson(anna)).toMatchObject({
      street: null,
      postalCode: null,
      city: null,
      country: null,
    });
    expect(await storedPerson(other)).toMatchObject({
      street: "Nowa 1",
      postalCode: "10115",
      city: "Berlin",
      country: "DE",
    });
    expect(JSON.stringify([received, audits])).not.toMatch(
      /lipowa|00-001|warszawa|"PL"/i,
    );
  });

  it("empties the address of a person in the archive", async () => {
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      ...ADDRESS,
      archivedAt: SAVED_AT,
    });

    expect(
      await erasePersonCommand({ id: archived, typedName: "Nowak" }),
    ).toEqual({ success: true });

    expect(await storedPerson(archived)).toMatchObject({
      street: null,
      postalCode: null,
      city: null,
      country: null,
      archivedAt: SAVED_AT,
    });
  });
});
