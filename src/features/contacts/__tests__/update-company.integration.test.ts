import {
  afterAll,
  afterEach,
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

import { prisma } from "@/shared/lib/prisma";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  leaveOrganization,
  NOT_FOUND,
  NOW,
  OWNER_NOT_MEMBER,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  storedCompany,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";

const VALUES = {
  country: "PL",
  identifierType: "other",
  identifierValue: "ABC/1",
  street: "Portowa 1",
  postalCode: "81-350",
  city: "Gdynia",
  email: "office@northwind.example",
  phone: "100",
  website: "https://www.contoso.example",
  emailDomain: "northwind.example",
};

const RECORD_CHANGED = {
  success: false,
  code: "core.record-changed",
  error: "Somebody saved this record first. Your changes are not saved.",
};

let world: World;
let company: string;

function update(fields: object, id = company) {
  return updateCompanyCommand({ id, version: SAVED_VERSION, ...fields });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  company = await seedCompany(world.orgA, "Northwind", {
    ...VALUES,
    ownerId: world.olga.id,
  });
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("changing a company", () => {
  it("saves the given field and keeps the others", async () => {
    expect(await update({ city: " Sopot " })).toEqual({ success: true });

    expect(await storedCompany(company)).toEqual({
      ...VALUES,
      id: company,
      organizationId: world.orgA,
      name: "Northwind",
      city: "Sopot",
      groupId: null,
      ownerId: world.olga.id,
      duplicateOfId: null,
      createdAt: SAVED_AT,
      updatedAt: new Date("2027-03-01T10:00:00.000Z"),
      archivedAt: null,
      archivedById: null,
    });
  });

  it("saves every field at once", async () => {
    expect(
      await update({
        name: "Contoso",
        country: "DE",
        identifierType: "other",
        identifierValue: "DE/2",
        street: "Hafen 2",
        postalCode: "20095",
        city: "Hamburg",
        email: "Info@Contoso.Example",
        phone: "200",
        website: "contoso.example",
        ownerId: world.marek.id,
      }),
    ).toEqual({ success: true });

    expect(await storedCompany(company)).toMatchObject({
      name: "Contoso",
      country: "DE",
      identifierType: "other",
      identifierValue: "DE/2",
      street: "Hafen 2",
      postalCode: "20095",
      city: "Hamburg",
      email: "info@contoso.example",
      emailDomain: "contoso.example",
      phone: "200",
      website: "https://contoso.example",
      ownerId: world.marek.id,
    });
  });

  it.each([null, ""])("empties a field with %j", async (empty) => {
    expect(
      await update({
        country: empty,
        street: empty,
        postalCode: empty,
        city: empty,
        email: empty,
        phone: empty,
        website: empty,
        identifierType: null,
        identifierValue: empty,
        ownerId: null,
      }),
    ).toEqual({ success: true });

    expect(await storedCompany(company)).toMatchObject({
      name: "Northwind",
      country: null,
      identifierType: null,
      identifierValue: null,
      street: null,
      postalCode: null,
      city: null,
      email: null,
      phone: null,
      website: null,
      emailDomain: null,
      ownerId: null,
    });
  });

  it.each([
    [{ email: "a@fabrikam.example" }, "fabrikam.example"],
    [{ email: null }, "contoso.example"],
    [{ email: "northwind@wp.pl" }, null],
    [{ website: "fabrikam.example" }, "northwind.example"],
    [{ email: null, website: null }, null],
    [{ email: null, website: "fabrikam.example" }, "fabrikam.example"],
  ])("with %j leaves the domain %j", async (fields, emailDomain) => {
    expect(await update(fields)).toEqual({ success: true });

    expect(await storedCompany(company)).toMatchObject({ emailDomain });
  });

  it("takes a new website for the domain when the saved email is empty", async () => {
    const id = await seedCompany(world.orgA, "Contoso");

    expect(await update({ website: "contoso.example" }, id)).toEqual({
      success: true,
    });
    expect(await storedCompany(id)).toMatchObject({
      emailDomain: "contoso.example",
    });
  });

  it("does not take what only the server writes", async () => {
    await update({
      city: "Sopot",
      organizationId: world.orgB,
      emailDomain: "evil.example",
      archivedAt: "2027-01-01T00:00:00.000Z",
    });

    expect(await storedCompany(company)).toMatchObject({
      city: "Sopot",
      organizationId: world.orgA,
      emailDomain: "northwind.example",
      archivedAt: null,
    });
  });
});

describe("the event of a changed company", () => {
  it("has the name of the field and no value, also in the log of changes", async () => {
    await update({ city: "Sopot", phone: "100" });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.company-updated",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { companyId: company, changedFields: ["city"] },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.company-updated",
        entityType: "contacts.company",
        entityId: company,
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        newData: { changedFields: ["city"] },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(
      /sopot|gdynia|northwind/i,
    );
  });

  it("has the fields in their order, without the domain", async () => {
    await update({ email: "a@fabrikam.example", city: null, name: "Fabrikam" });

    expect(received.map(({ payload }) => payload)).toEqual([
      { companyId: company, changedFields: ["name", "city", "email"] },
    ]);
  });
});

describe("a form saved without a change", () => {
  it.each([
    ["no field", {}],
    [
      "the same values",
      {
        name: " Northwind ",
        city: "Gdynia",
        email: "OFFICE@northwind.example",
        website: "https://www.contoso.example",
      },
    ],
  ])("with %s writes nothing and succeeds", async (_name, fields) => {
    expect(await update(fields)).toEqual({ success: true });

    expect(await storedCompany(company)).toMatchObject({
      updatedAt: SAVED_AT,
    });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });
});

describe("two people who change one company", () => {
  it("are told about it: the second one changes nothing", async () => {
    expect(await update({ city: "Gdańsk" })).toEqual({ success: true });
    expect(await update({ city: "Sopot" })).toEqual(RECORD_CHANGED);

    expect(await storedCompany(company)).toMatchObject({ city: "Gdańsk" });
    expect(received).toHaveLength(1);
  });

  it("at the same moment: exactly one is saved", async () => {
    const results = await Promise.all([
      update({ city: "Gdańsk" }),
      update({ city: "Sopot" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(await storedCompany(company)).toMatchObject({
      city: results[0]?.success ? "Gdańsk" : "Sopot",
    });
    expect(received).toHaveLength(1);
  });
});

describe("the owner of a changed company", () => {
  it("who left the organization does not block another field", async () => {
    await leaveOrganization(world.olga, world.orgA);

    expect(await update({ city: "Sopot", ownerId: world.olga.id })).toEqual({
      success: true,
    });
    expect(await storedCompany(company)).toMatchObject({
      city: "Sopot",
      ownerId: world.olga.id,
    });
    expect(received.map(({ payload }) => payload)).toEqual([
      { companyId: company, changedFields: ["city"] },
    ]);
  });

  it("who left the organization and is not sent stays too", async () => {
    await leaveOrganization(world.olga, world.orgA);

    expect(await update({ city: "Sopot" })).toEqual({ success: true });
    expect(await storedCompany(company)).toMatchObject({
      ownerId: world.olga.id,
    });
  });

  it("cannot be a person outside of the organization", async () => {
    for (const ownerId of [world.celina.id, world.support.id, UNKNOWN_ID]) {
      expect(await update({ city: "Sopot", ownerId })).toEqual(
        OWNER_NOT_MEMBER,
      );
    }
    expect(await storedCompany(company)).toMatchObject({
      city: "Gdynia",
      ownerId: world.olga.id,
      updatedAt: SAVED_AT,
    });
    expect(received).toEqual([]);
  });
});

describe("a change that is refused", () => {
  it.each([
    [{ website: "javascript:alert(1)" }],
    [{ identifierType: "other" }],
    [{ identifierValue: "ABC/2" }],
    [{ identifierValue: null }],
    [{ name: "" }],
    [{ country: "POL" }],
    [{ city: "a\u0000b" }],
    [{ version: "yesterday" }],
    [{ version: undefined }],
    [{ id: "company-1" }],
  ])("has the input %j", async (fields) => {
    expect(await update({ city: "Sopot", ...fields })).toEqual(INVALID_INPUT);
    expect(await storedCompany(company)).toMatchObject({
      name: "Northwind",
      city: "Gdynia",
      updatedAt: SAVED_AT,
    });
    expect(received).toEqual([]);
  });

  it("is of an archived company or an unknown one", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      city: "Gdynia",
      archivedAt: SAVED_AT,
      archivedById: world.olga.id,
    });

    expect(await update({ city: "Sopot" }, archived)).toEqual(NOT_FOUND);
    expect(await update({ city: "Sopot" }, UNKNOWN_ID)).toEqual(NOT_FOUND);
    expect(await storedCompany(archived)).toMatchObject({
      city: "Gdynia",
      updatedAt: SAVED_AT,
    });
    expect(received).toEqual([]);
  });

  it("is refused by the database", async () => {
    await refuseWrites();

    expect(await update({ city: "Sopot" })).toEqual(SAVE_FAILED);
    expect(await storedCompany(company)).toMatchObject({ city: "Gdynia" });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });
});
