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
import { createPersonCommand } from "../services/commands/create-person-command";
import { updatePersonCommand } from "../services/commands/update-person-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOW,
  received,
  RECORD_CHANGED,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import {
  ADDRESS,
  ANNA,
  contactsTables,
  NO_ADDRESS,
  seedPerson,
  storedLinks,
  storedPeople,
  storedPerson,
} from "./people-fixture";

const WRONG_ADDRESSES = [
  ["a street of 201 characters", { street: "x".repeat(201) }],
  ["a postal code of 21 characters", { postalCode: "1".repeat(21) }],
  ["a city of 101 characters", { city: "x".repeat(101) }],
  ["the country pl", { country: "pl" }],
  ["the country POL", { country: "POL" }],
  ["a null character in the street", { street: "a\u0000b" }],
  ["a null character in the postal code", { postalCode: "1\u00002" }],
  ["a null character in the city", { city: "a\u0000b" }],
  ["a number as the street", { street: 5 }],
] as const;

let world: World;
let anna: string;

async function created(fields: object): Promise<string> {
  const result = await createPersonCommand({ ...ANNA, ...fields });
  expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
  return result.data?.id ?? "";
}

function update(fields: object, id = anna) {
  return updatePersonCommand({
    id,
    version: SAVED_VERSION,
    ...ANNA,
    ...fields,
  });
}

function sentPayloads(): unknown[] {
  return received.map(({ payload }) => payload);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  anna = await seedPerson(world.orgA, { ...ANNA, ...ADDRESS });
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the address of a new person", () => {
  it("is saved without the spaces around it", async () => {
    const id = await created({
      street: " Lipowa 5 ",
      postalCode: " 00-001 ",
      city: " Warszawa ",
      country: "PL",
    });

    expect(await storedPerson(id)).toMatchObject({
      firstName: "Anna",
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
    });
  });

  it("is saved for a person added together with a company", async () => {
    const company = await seedCompany(world.orgA, "Northwind");

    const id = await created({
      ...ADDRESS,
      company: { id: company, jobTitle: null },
    });

    expect(await storedPerson(id)).toMatchObject({
      street: "Lipowa 5",
      city: "Warszawa",
    });
    expect(await storedLinks({ personId: id })).toHaveLength(1);
  });

  it("is empty when the four fields are missing, empty or null", async () => {
    const empty = { street: "", postalCode: "", city: "", country: "" };

    for (const fields of [{}, empty, NO_ADDRESS]) {
      const id = await created(fields);

      expect(await storedPerson(id)).toMatchObject({
        street: null,
        postalCode: null,
        city: null,
        country: null,
      });
    }
  });

  it("can have only some of the fields", async () => {
    const id = await created({ city: "Warszawa", street: "   " });

    expect(await storedPerson(id)).toMatchObject({
      street: null,
      postalCode: null,
      city: "Warszawa",
      country: null,
    });
  });

  it("can be as long as its limits", async () => {
    const id = await created({
      street: "s".repeat(200),
      postalCode: "1".repeat(20),
      city: "c".repeat(100),
    });

    expect(await storedPerson(id)).toMatchObject({
      street: "s".repeat(200),
      postalCode: "1".repeat(20),
      city: "c".repeat(100),
    });
  });

  it("is in no event and no entry of the log", async () => {
    const id = await created(ADDRESS);

    expect(sentPayloads()).toEqual([{ personId: id }]);
    expect(audits).toHaveLength(1);
    expect(JSON.stringify([received, audits])).not.toMatch(
      /lipowa|00-001|warszawa|"PL"/i,
    );
  });

  it.each(WRONG_ADDRESSES)(
    "is refused with %s, and nobody is added",
    async (_name, fields) => {
      expect(
        await createPersonCommand({ ...ANNA, ...ADDRESS, ...fields }),
      ).toEqual(INVALID_INPUT);

      expect(await storedPeople(world.orgA)).toBe(1);
      expect(received).toEqual([]);
      expect(audits).toEqual([]);
    },
  );
});

describe("a change of the address of a person", () => {
  it("saves every field and names all changed ones in their order", async () => {
    expect(
      await updatePersonCommand({
        country: "DE",
        city: " Berlin ",
        postalCode: " 10115 ",
        street: " Invalidenstr. 1 ",
        phone: "200",
        email: "ewa@contoso.example",
        lastName: "Kowalska",
        firstName: "Ewa",
        version: SAVED_VERSION,
        id: anna,
      }),
    ).toEqual({ success: true });

    expect(await storedPerson(anna)).toMatchObject({
      firstName: "Ewa",
      lastName: "Kowalska",
      email: "ewa@contoso.example",
      phone: "200",
      street: "Invalidenstr. 1",
      postalCode: "10115",
      city: "Berlin",
      country: "DE",
      updatedAt: new Date("2027-03-01T10:00:00.000Z"),
    });
    expect(sentPayloads()).toEqual([
      {
        personId: anna,
        changedFields: [
          "firstName",
          "lastName",
          "email",
          "phone",
          "street",
          "postalCode",
          "city",
          "country",
        ],
      },
    ]);
  });

  it("of only the city names the city and never its value", async () => {
    expect(await update({ ...ADDRESS, city: "Sopot" })).toEqual({
      success: true,
    });

    expect(await storedPerson(anna)).toMatchObject({
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Sopot",
      country: "PL",
    });
    expect(sentPayloads()).toEqual([
      { personId: anna, changedFields: ["city"] },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.person-updated",
        entityId: anna,
        newData: { changedFields: ["city"] },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(
      /sopot|warszawa|lipowa|00-001/i,
    );
  });

  it.each(["", null])("to %j empties each field", async (empty) => {
    expect(
      await update({
        street: empty,
        postalCode: empty,
        city: empty,
        country: empty,
      }),
    ).toEqual({ success: true });

    expect(await storedPerson(anna)).toMatchObject({
      firstName: "Anna",
      street: null,
      postalCode: null,
      city: null,
      country: null,
    });
    expect(sentPayloads()).toEqual([
      {
        personId: anna,
        changedFields: ["street", "postalCode", "city", "country"],
      },
    ]);
  });

  it("of one person leaves another one", async () => {
    const other = await seedPerson(world.orgA, { ...ANNA, ...ADDRESS });

    expect(await update({ city: "Sopot" })).toEqual({ success: true });

    expect(await storedPerson(other)).toMatchObject({
      city: "Warszawa",
      updatedAt: SAVED_AT,
    });
  });

  it("sent twice with one version is saved once", async () => {
    expect(await update({ city: "Sopot" })).toEqual({ success: true });
    expect(await update({ city: "Gdynia" })).toEqual(RECORD_CHANGED);

    expect(await storedPerson(anna)).toMatchObject({ city: "Sopot" });
    expect(received).toHaveLength(1);
  });
});

describe("a change of a person without the fields of the address", () => {
  it("keeps the saved address", async () => {
    expect(await update({ phone: "200" })).toEqual({ success: true });

    expect(await storedPerson(anna)).toMatchObject({
      phone: "200",
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
    });
    expect(sentPayloads()).toEqual([
      { personId: anna, changedFields: ["phone"] },
    ]);
  });

  it("keeps it also when the fields are there as undefined", async () => {
    expect(
      await update({
        phone: "200",
        street: undefined,
        postalCode: undefined,
        city: undefined,
        country: undefined,
      }),
    ).toEqual({ success: true });

    expect(await storedPerson(anna)).toMatchObject({
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
    });
  });

  it("and without any other change writes nothing and sends nothing", async () => {
    const before = await contactsTables();

    expect(await update({})).toEqual({ success: true });

    expect(await contactsTables()).toEqual(before);
    expect(await storedPerson(anna)).toMatchObject({ updatedAt: SAVED_AT });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it.each([
    [
      "street",
      { postalCode: "10115", city: "Berlin", country: "DE" },
      {
        street: "Lipowa 5",
        postalCode: "10115",
        city: "Berlin",
        country: "DE",
      },
      ["postalCode", "city", "country"],
    ],
    [
      "postalCode",
      { street: "Nowa 1", city: "Berlin", country: "DE" },
      { street: "Nowa 1", postalCode: "00-001", city: "Berlin", country: "DE" },
      ["street", "city", "country"],
    ],
    [
      "city",
      { street: "Nowa 1", postalCode: "10115", country: "DE" },
      {
        street: "Nowa 1",
        postalCode: "10115",
        city: "Warszawa",
        country: "DE",
      },
      ["street", "postalCode", "country"],
    ],
    [
      "country",
      { street: "Nowa 1", postalCode: "10115", city: "Berlin" },
      { street: "Nowa 1", postalCode: "10115", city: "Berlin", country: "PL" },
      ["street", "postalCode", "city"],
    ],
  ])(
    "keeps the %s when only this one is missing",
    async (_missing, typed, saved, changedFields) => {
      expect(await update(typed)).toEqual({ success: true });

      expect(await storedPerson(anna)).toMatchObject(saved);
      expect(sentPayloads()).toEqual([{ personId: anna, changedFields }]);
    },
  );
});

describe("the same address saved again", () => {
  it.each([
    ["with spaces around it", ADDRESS, { ...ADDRESS, street: " Lipowa 5 " }],
    [
      "as empty texts for a person without one",
      NO_ADDRESS,
      { street: "", postalCode: "  ", city: "", country: "" },
    ],
  ])("%s is no change", async (_name, saved, typed) => {
    const id = await seedPerson(world.orgA, { ...ANNA, ...saved });

    expect(await update(typed, id)).toEqual({ success: true });

    expect(await storedPerson(id)).toMatchObject({
      ...saved,
      updatedAt: SAVED_AT,
    });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });
});

describe("a change of the address that is refused", () => {
  it.each(WRONG_ADDRESSES)(
    "has %s, and nothing is written",
    async (_name, fields) => {
      const before = await contactsTables();

      expect(await update({ phone: "200", ...fields })).toEqual(INVALID_INPUT);

      expect(await contactsTables()).toEqual(before);
      expect(received).toEqual([]);
      expect(audits).toEqual([]);
    },
  );

  it("is refused by the database", async () => {
    await refuseWrites("contact_people");

    expect(await update({ city: "Sopot" })).toEqual(SAVE_FAILED);

    expect(await storedPerson(anna)).toMatchObject({ city: "Warszawa" });
    expect(received).toEqual([]);
  });
});
