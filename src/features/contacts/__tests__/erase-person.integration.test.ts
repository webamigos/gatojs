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
import { erasePersonCommand } from "../services/commands/erase-person-command";
import {
  allowWrites,
  audits,
  createWorld,
  DENIED,
  forgetTraces,
  giveRole,
  INVALID_INPUT,
  NOW,
  PERSON_ERASED,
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
  contactsTables,
  linkPerson,
  NO_PERSONAL_DATA,
  seedPerson,
  storedLinks,
  storedPerson,
} from "./people-fixture";

const IMPERSONATION_BLOCKED = {
  success: false,
  code: "core.impersonation-blocked",
  error:
    "This action is not available while you act as another user. Return to your own account first.",
};

let world: World;
let northwind: string;
let contoso: string;
let anna: string;
let ewa: string;

function erase(typedName: unknown = "Nowak", id = anna) {
  return erasePersonCommand({ id, typedName });
}

async function expectRefused(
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
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  anna = await seedPerson(world.orgA, ANNA);
  ewa = await seedPerson(world.orgA, { firstName: "Ewa", lastName: "Nowak" });
  northwind = await seedCompany(world.orgA, "Northwind", {
    primaryPersonId: anna,
  });
  contoso = await seedCompany(world.orgA, "Contoso", { primaryPersonId: ewa });
  await linkPerson(world.orgA, northwind, anna, "Accountant");
  await linkPerson(world.orgA, contoso, anna, "Accountant");
  await linkPerson(world.orgA, contoso, ewa, "Director");
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("removing the data of a person", () => {
  it("empties and archives the person, and keeps the row", async () => {
    expect(await erase(" Nowak ")).toEqual({ success: true });

    expect(await storedPerson(anna)).toEqual({
      id: anna,
      organizationId: world.orgA,
      firstName: null,
      lastName: null,
      email: null,
      phone: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      createdAt: SAVED_AT,
      updatedAt: new Date("2027-03-01T10:00:00.000Z"),
      archivedAt: new Date("2027-03-01T10:00:00.000Z"),
      archivedById: world.olga.id,
      erasedAt: new Date("2027-03-01T10:00:00.000Z"),
    });
  });

  it("removes the links and the main person, also of an archived company", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      primaryPersonId: anna,
      archivedAt: SAVED_AT,
    });
    await linkPerson(world.orgA, archived, anna, "Accountant");

    expect(await erase()).toEqual({ success: true });

    expect(await storedLinks({ personId: anna })).toEqual([]);
    for (const id of [northwind, archived]) {
      expect(await storedCompany(id)).toMatchObject({ primaryPersonId: null });
    }
    expect(await storedCompany(archived)).toMatchObject({
      name: "Old",
      archivedAt: SAVED_AT,
    });
  });

  it("leaves other people, their links and the companies", async () => {
    expect(await erase()).toEqual({ success: true });

    expect(await storedPerson(ewa)).toMatchObject({
      firstName: "Ewa",
      lastName: "Nowak",
      erasedAt: null,
      archivedAt: null,
      updatedAt: SAVED_AT,
    });
    expect(await storedLinks({ personId: ewa })).toEqual([
      { companyId: contoso, personId: ewa, jobTitle: "Director" },
    ]);
    expect(await storedCompany(northwind)).toMatchObject({
      name: "Northwind",
      archivedAt: null,
    });
    expect(await storedCompany(contoso)).toMatchObject({
      primaryPersonId: ewa,
      updatedAt: SAVED_AT,
    });
  });

  it("leaves no personal value in any table, event or entry of the log", async () => {
    expect(await erase()).toEqual({ success: true });

    const left = JSON.stringify([await contactsTables(), received, audits]);
    expect(left).not.toMatch(/anna|northwind\.example|555100|accountant/i);
    expect(JSON.stringify([received, audits])).not.toMatch(/nowak/i);
  });

  it("sends one event with only the id and writes one entry of the log", async () => {
    await erase();

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.person-erased",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { personId: anna },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.person-erased",
        entityType: "contacts.person",
        entityId: anna,
        organizationId: world.orgA,
        actorUserId: world.olga.id,
      }),
    ]);
    expect(Object.keys(audits[0] ?? {})).not.toContain("newData");
    expect(Object.keys(audits[0] ?? {})).not.toContain("oldData");
  });

  it("works for an archived person and keeps who archived and when", async () => {
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
      archivedById: world.marek.id,
    });

    expect(await erase("Nowak", archived)).toEqual({ success: true });

    expect(await storedPerson(archived)).toMatchObject({
      ...NO_PERSONAL_DATA,
      archivedAt: SAVED_AT,
      archivedById: world.marek.id,
      erasedAt: NOW,
    });
  });

  it("takes the first name when there is no last name", async () => {
    const onlyFirst = await seedPerson(world.orgA, { firstName: "Zofia" });

    expect(await erase("Zofia", onlyFirst)).toEqual({ success: true });
    expect(await storedPerson(onlyFirst)).toMatchObject(NO_PERSONAL_DATA);
  });

  it("is open to an admin", async () => {
    await giveRole(world.marek, world.orgA, "admin");
    await signInAs(world.marek, world.orgA);

    expect(await erase()).toEqual({ success: true });
  });
});

describe("the second removal", () => {
  it("is refused and sends no second event", async () => {
    await erase();
    vi.setSystemTime(new Date("2027-03-02T10:00:00.000Z"));

    for (const typedName of ["Nowak", "x"]) {
      expect(await erase(typedName)).toEqual(PERSON_ERASED);
    }

    expect(await storedPerson(anna)).toMatchObject({ erasedAt: NOW });
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it("at the same moment sends one event", async () => {
    const results = await Promise.all([erase(), erase(), erase()]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([
      PERSON_ERASED,
      PERSON_ERASED,
    ]);
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });
});

describe("a removal that is refused", () => {
  it.each([
    "nowak",
    "NOWAK",
    "Nowa",
    "Nowakk",
    "Anna",
    "Anna Nowak",
    "anna@northwind.example",
    "",
    "  ",
    null,
    undefined,
    ["Nowak"],
  ])("has the typed name %j", async (typedName) => {
    await expectRefused(
      () => erasePersonCommand({ id: anna, typedName }),
      INVALID_INPUT,
    );
  });

  it("has the id of nobody", async () => {
    await expectRefused(() => erase("Nowak", "anna"), INVALID_INPUT);
    await expectRefused(
      () => erase("Nowak", UNKNOWN_ID),
      expect.objectContaining({
        success: false,
        code: expect.stringMatching(
          /^(contacts\.person-not-found|core\.record-not-found)$/,
        ),
      }),
    );
  });

  it("is asked for by a member", async () => {
    await signInAs(world.marek, world.orgA);

    await expectRefused(() => erase(), DENIED);
  });

  it("is asked for by somebody who acts as the owner", async () => {
    await signInAs(world.olga, world.orgA, world.support.id);

    await expectRefused(() => erase(), IMPERSONATION_BLOCKED);
  });

  it.each([
    ["contact_people", "UPDATE"],
    ["contact_company_people", "DELETE"],
    ["contact_companies", "UPDATE"],
  ] as const)("changes nothing when %s refuses %s", async (table, writes) => {
    await refuseWrites(table, writes);

    await expectRefused(() => erase(), SAVE_FAILED);
  });
});
