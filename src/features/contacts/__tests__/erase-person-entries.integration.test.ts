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

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { prisma } from "@/shared/lib/prisma";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import {
  allowWrites,
  audits,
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
  type World,
} from "./contacts-fixture";
import { seedEntry, storedEntries, textsAbout } from "./entries-fixture";
import {
  ANNA,
  contactsTables,
  linkPerson,
  NO_PERSONAL_DATA,
  seedPerson,
  storedLinks,
  storedPerson,
} from "./people-fixture";

let world: World;
let northwind: string;
let anna: string;
let ewa: string;

const erase = (typedName = "Nowak") =>
  erasePersonCommand({ id: anna, typedName });

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  ewa = await seedPerson(world.orgA, { firstName: "Ewa" });
  await linkPerson(world.orgA, northwind, anna, "Accountant");
  await seedEntry(world.orgA, {
    text: "Write to anna@northwind.example",
    personId: anna,
    authorId: world.marek.id,
  });
  await seedEntry(world.orgA, {
    text: "Anna with the company",
    personId: anna,
    companyId: northwind,
  });
  await seedEntry(world.orgA, { text: "Company", companyId: northwind });
  await seedEntry(world.orgA, {
    text: "Ewa",
    personId: ewa,
    companyId: northwind,
  });
  await seedEntry(world.orgB, {
    text: "Foreign",
    personId: await seedPerson(world.orgB, ANNA),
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

describe("the history of a person whose data is removed", () => {
  it("is deleted, also what has a company, and the rest stays", async () => {
    expect(await erase()).toEqual({ success: true });

    expect(await storedPerson(anna)).toMatchObject({
      ...NO_PERSONAL_DATA,
      erasedAt: NOW,
    });
    expect(await storedLinks({ personId: anna })).toEqual([]);
    expect(await textsAbout(anna)).toEqual([]);
    expect(await storedEntries(world.orgA)).toMatchObject([
      { text: "Company", companyId: northwind, updatedAt: SAVED_AT },
      { text: "Ewa", personId: ewa, updatedAt: SAVED_AT },
    ]);
    expect(await storedEntries(world.orgA)).toHaveLength(2);
    expect(await storedEntries(world.orgB)).toMatchObject([
      { text: "Foreign" },
    ]);
  });

  it("leaves the email of the person in no table of the organization", async () => {
    await prisma.person.deleteMany({
      where: { organizationId: world.orgB, archivedAt: anyArchiveState },
    });

    await erase();

    expect(JSON.stringify(await contactsTables())).not.toContain(
      "anna@northwind.example",
    );
  });

  it("is deleted from an archived company too", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });
    await seedEntry(world.orgA, { personId: anna, companyId: archived });

    await erase();

    expect(await textsAbout(anna)).toEqual([]);
    expect(await storedCompany(archived)).toMatchObject({ name: "Old" });
  });

  it("is announced by the one event of the removal", async () => {
    await erase();

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.person-erased",
        payload: { personId: anna },
      }),
    ]);
    expect(audits).toHaveLength(1);
  });

  it.each([
    ["the name is wrong", "Anna", INVALID_INPUT, false],
    ["the database refuses", "Nowak", SAVE_FAILED, true],
  ])("stays when %s", async (_name, typedName, answer, isBroken) => {
    const before = await contactsTables();
    if (isBroken) {
      await refuseWrites("contact_entries", "DELETE");
    }

    expect(await erase(typedName)).toEqual(answer);

    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
  });
});
