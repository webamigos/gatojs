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
import {
  allowWrites,
  audits,
  COMPANY_NOT_FOUND,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOW,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedCompany,
  signInAs,
  storedCompany,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  storedLinks,
  storedPeople,
  storedPerson,
} from "./people-fixture";

let world: World;
let northwind: string;

async function created(input: object): Promise<string> {
  const result = await createPersonCommand(input);
  expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
  return result.data?.id ?? "";
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("adding a person", () => {
  it("saves the cleaned fields in the active organization", async () => {
    const id = await created({
      firstName: " Anna ",
      lastName: " Nowak ",
      email: "Anna@Northwind.Example",
      phone: " 555100 ",
      organizationId: world.orgB,
      erasedAt: "2027-01-01T00:00:00.000Z",
      archivedAt: "2027-01-01T00:00:00.000Z",
    });

    expect(await storedPerson(id)).toEqual({
      id,
      organizationId: world.orgA,
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@northwind.example",
      phone: "555100",
      street: null,
      postalCode: null,
      city: null,
      country: null,
      createdAt: new Date("2027-03-01T10:00:00.000Z"),
      updatedAt: new Date("2027-03-01T10:00:00.000Z"),
      archivedAt: null,
      archivedById: null,
      erasedAt: null,
    });
    expect(await storedLinks({ personId: id })).toEqual([]);
    expect(await storedPeople(world.orgB)).toBe(0);
  });

  it.each([
    ["Anna", null],
    [null, "Nowak"],
  ])("needs one name: %j and %j", async (firstName, lastName) => {
    const id = await created({ firstName, lastName, email: "", phone: "" });

    expect(await storedPerson(id)).toMatchObject({
      firstName,
      lastName,
      email: null,
      phone: null,
    });
  });

  it("allows two people with one email", async () => {
    const first = await created(ANNA);
    const second = await created(ANNA);

    expect(second).not.toBe(first);
    expect(await storedPeople(world.orgA)).toBe(2);
  });

  it("sends one event with only the id, and writes one entry of the log", async () => {
    const id = await created(ANNA);

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.person-created",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { personId: id },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.person-created",
        entityType: "contacts.person",
        entityId: id,
        organizationId: world.orgA,
        actorUserId: world.marek.id,
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(
      /anna|nowak|555100/i,
    );
  });
});

describe("adding a person to a company", () => {
  it("links the person with the job title and makes nobody the main person", async () => {
    const id = await created({
      ...ANNA,
      company: { id: northwind, jobTitle: " Accountant " },
    });

    expect(await storedLinks({ companyId: northwind })).toEqual([
      { companyId: northwind, personId: id, jobTitle: "Accountant" },
    ]);
    expect(await storedCompany(northwind)).toMatchObject({
      primaryPersonId: null,
      updatedAt: SAVED_AT,
    });
  });

  it("sends the event of the person, then the one of the link", async () => {
    const id = await created({
      ...ANNA,
      company: { id: northwind, jobTitle: "Accountant" },
    });

    expect(received.map(({ name, payload }) => [name, payload])).toEqual([
      ["contacts.person-created", { personId: id }],
      ["contacts.person-linked", { companyId: northwind, personId: id }],
    ]);
    expect(audits).toHaveLength(2);
    expect(JSON.stringify([received, audits])).not.toMatch(
      /anna|nowak|accountant|555100/i,
    );
  });
});

describe("a person who is not added", () => {
  afterEach(async () => {
    expect(await storedPeople(world.orgA)).toBe(0);
    expect(await storedPeople(world.orgB)).toBe(0);
    expect(await storedLinks({ companyId: northwind })).toEqual([]);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("has a company that is foreign, archived or unknown", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign");
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });

    for (const id of [foreign, archived, UNKNOWN_ID]) {
      expect(
        await createPersonCommand({ ...ANNA, company: { id, jobTitle: null } }),
      ).toEqual(COMPANY_NOT_FOUND);
    }
  });

  it.each([
    [undefined],
    [null],
    [{}],
    [{ ...ANNA, firstName: "", lastName: "  " }],
    [{ ...ANNA, firstName: null, lastName: null }],
    [{ ...ANNA, email: "anna" }],
    [{ ...ANNA, lastName: "a\u0000b" }],
    [{ ...ANNA, company: { id: "northwind", jobTitle: null } }],
  ])("has the input %j", async (input) => {
    expect(await createPersonCommand(input)).toEqual(INVALID_INPUT);
  });

  it.each(["contact_people", "contact_company_people"] as const)(
    "is refused by the table %s",
    async (table) => {
      await refuseWrites(table);

      expect(
        await createPersonCommand({
          ...ANNA,
          company: { id: northwind, jobTitle: null },
        }),
      ).toEqual(SAVE_FAILED);
    },
  );
});
