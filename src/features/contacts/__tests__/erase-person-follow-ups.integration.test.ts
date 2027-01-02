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
  type World,
} from "./contacts-fixture";
import {
  CLOSED,
  notesAbout,
  seedFollowUp,
  storedFollowUps,
} from "./follow-ups-fixture";
import { ANNA, contactsTables, seedPerson } from "./people-fixture";

let world: World;
let northwind: string;
let anna: string;
let ewa: string;

const erase = (typedName = "Nowak") =>
  erasePersonCommand({ id: anna, typedName });

const seed = (note: string, fields: object) =>
  seedFollowUp(world.orgA, "2027-03-10", { note, ...fields });

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  const old = await seedCompany(world.orgA, "Old", { archivedAt: SAVED_AT });
  anna = await seedPerson(world.orgA, ANNA);
  ewa = await seedPerson(world.orgA, { firstName: "Ewa" });
  await seed("Write to anna@northwind.example", { personId: anna });
  await seed("With the company", { personId: anna, companyId: northwind });
  await seed("With an archived company", { personId: anna, companyId: old });
  await seed("Closed", { personId: anna, ...CLOSED });
  await seed("Closed with the company", {
    personId: anna,
    companyId: northwind,
    ...CLOSED,
  });
  await seedFollowUp(world.orgA, "2027-03-11", {
    note: "Company",
    companyId: northwind,
  });
  await seedFollowUp(world.orgA, "2027-03-12", {
    note: "Ewa",
    companyId: northwind,
    personId: ewa,
  });
  await seedFollowUp(world.orgA, "2027-03-13", {
    note: "Company closed",
    companyId: northwind,
    ...CLOSED,
  });
  await seedFollowUp(world.orgB, "2027-03-10", {
    note: "Foreign",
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

describe("the follow-ups of a person whose data is removed", () => {
  it("are deleted, open and closed, also with a company, and the rest stays", async () => {
    expect(await erase()).toEqual({ success: true });

    expect(await notesAbout(anna)).toEqual([]);
    const left = await storedFollowUps(world.orgA);
    expect(left.map(({ note }) => note)).toEqual([
      "Company",
      "Ewa",
      "Company closed",
    ]);
    expect(left).toMatchObject([
      { companyId: northwind, updatedAt: SAVED_AT },
      { personId: ewa, updatedAt: SAVED_AT },
      { companyId: northwind, updatedAt: SAVED_AT },
    ]);
    expect(await storedFollowUps(world.orgB)).toMatchObject([
      { note: "Foreign" },
    ]);
  });

  it("leave the email of the person in no table of the organization", async () => {
    await prisma.person.deleteMany({
      where: { organizationId: world.orgB, archivedAt: anyArchiveState },
    });

    await erase();

    expect(JSON.stringify(await contactsTables())).not.toContain(
      "anna@northwind.example",
    );
  });

  it("are deleted with an archived person too", async () => {
    await prisma.person.updateMany({
      where: { id: anna, organizationId: world.orgA },
      data: { archivedAt: SAVED_AT },
    });

    expect(await erase()).toEqual({ success: true });

    expect(await notesAbout(anna)).toEqual([]);
  });

  it("are announced by the one event of the removal", async () => {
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
  ])("stay when %s", async (_name, typedName, answer, isBroken) => {
    const before = await contactsTables();
    if (isBroken) {
      await refuseWrites("contact_follow_ups", "DELETE");
    }

    expect(await erase(typedName)).toEqual(answer);

    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
  });
});
