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

import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { prisma } from "@/shared/lib/prisma";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import { updatePersonCommand } from "../services/commands/update-person-command";
import {
  audits,
  createWorld,
  forgetTraces,
  NOT_FOUND,
  NOW,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  storedCompany,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  contactsTables,
  runWhileUncommitted,
  seedPerson,
  storedPerson,
} from "./people-fixture";

const OLD_VERSION = "2027-03-01T08:00:00.000Z";

let world: World;
let northwind: string;
let anna: string;

const updateCompany = (fields: object = {}) =>
  updateCompanyCommand({
    id: northwind,
    version: SAVED_VERSION,
    city: "Sopot",
    ...fields,
  });
const updatePerson = (fields: object = {}) =>
  updatePersonCommand({
    ...ANNA,
    id: anna,
    version: SAVED_VERSION,
    phone: "200",
    ...fields,
  });

const changeCompany = (data: object) => async (tx: DataScopeClient) => {
  await tx.company.updateMany({ where: { id: northwind }, data });
};
const changePerson = (data: object) => async (tx: DataScopeClient) => {
  await tx.person.updateMany({ where: { id: anna }, data });
};

function expectNoTraces(): void {
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind", { city: "Gdynia" });
  anna = await seedPerson(world.orgA, ANNA);
  forgetTraces();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a record that somebody saves between the read and the write", () => {
  it("is a changed company and keeps the first change", async () => {
    expect(
      await runWhileUncommitted(
        changeCompany({ city: "Gdańsk", updatedAt: NOW }),
        updateCompany,
      ),
    ).toEqual(RECORD_CHANGED);

    expect(await storedCompany(northwind)).toMatchObject({
      city: "Gdańsk",
      updatedAt: NOW,
    });
    expectNoTraces();
  });

  it("is a changed person and keeps the first change", async () => {
    expect(
      await runWhileUncommitted(
        changePerson({ phone: "300", updatedAt: NOW }),
        updatePerson,
      ),
    ).toEqual(RECORD_CHANGED);

    expect(await storedPerson(anna)).toMatchObject({
      phone: "300",
      updatedAt: NOW,
    });
    expectNoTraces();
  });
});

describe("a record that somebody archives between the read and the write", () => {
  it("is a company that is not found", async () => {
    expect(
      await runWhileUncommitted(
        changeCompany({ archivedAt: NOW }),
        updateCompany,
      ),
    ).toEqual(NOT_FOUND);

    expect(await storedCompany(northwind)).toMatchObject({
      city: "Gdynia",
      archivedAt: NOW,
    });
    expectNoTraces();
  });

  it("is a person that is not found", async () => {
    expect(
      await runWhileUncommitted(
        changePerson({ archivedAt: NOW }),
        updatePerson,
      ),
    ).toEqual(NOT_FOUND);

    expect(await storedPerson(anna)).toMatchObject({
      phone: "555100",
      archivedAt: NOW,
    });
    expectNoTraces();
  });
});

describe("a form with an old version", () => {
  it.each([
    ["with a change", {}],
    ["without a change", { city: "Gdynia" }],
  ])("of a company %s is refused", async (_name, fields) => {
    const before = await contactsTables();

    expect(await updateCompany({ ...fields, version: OLD_VERSION })).toEqual(
      RECORD_CHANGED,
    );

    expect(await contactsTables()).toEqual(before);
    expectNoTraces();
  });

  it("of a foreign or an unknown record does not say that it changed", async () => {
    const foreignCompany = await seedCompany(world.orgB, "Foreign");
    const foreignPerson = await seedPerson(world.orgB, ANNA);
    const before = await contactsTables();

    for (const version of [SAVED_VERSION, OLD_VERSION]) {
      for (const id of [foreignCompany, UNKNOWN_ID]) {
        expect(await updateCompany({ id, version })).toEqual(NOT_FOUND);
      }
      for (const id of [foreignPerson, UNKNOWN_ID]) {
        expect(await updatePerson({ id, version })).toEqual(NOT_FOUND);
      }
    }

    expect(await contactsTables()).toEqual(before);
    expectNoTraces();
  });
});
