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
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { prisma } from "@/shared/lib/prisma";
import { addEntryCommand } from "../services/commands/add-entry-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { updateEntryCommand } from "../services/commands/update-entry-command";
import { lockPerson } from "../services/person-lock";
import {
  createWorld,
  forgetTraces,
  NOW,
  PERSON_ERASED,
  received,
  recordTraces,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedEntry, storedEntry, textsAbout } from "./entries-fixture";
import {
  ANNA,
  NO_PERSONAL_DATA,
  runWhileUncommitted,
  seedPerson,
} from "./people-fixture";

const FIELDS = { kind: "call", text: "Called Anna" };

let world: World;
let northwind: string;
let anna: string;
let entry: string;

const erase = () => erasePersonCommand({ id: anna, typedName: "Nowak" });
const add = () =>
  addEntryCommand({ ...FIELDS, companyId: northwind, personId: anna });
const update = () =>
  updateEntryCommand({
    ...FIELDS,
    id: entry,
    version: SAVED_VERSION,
    companyId: northwind,
    personId: anna,
  });

async function eraseUncommitted(tx: DataScopeClient): Promise<void> {
  await lockPerson(tx, { organizationId: world.orgA }, anna);
  await tx.contactEntry.deleteMany({ where: { personId: anna } });
  await tx.person.updateMany({
    where: { id: anna, archivedAt: anyArchiveState },
    data: {
      ...NO_PERSONAL_DATA,
      erasedAt: NOW,
      archivedAt: NOW,
      updatedAt: NOW,
    },
  });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  entry = await seedEntry(world.orgA, { companyId: northwind });
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a person whose data is being removed", () => {
  it("gets no new entry", async () => {
    expect(await runWhileUncommitted(eraseUncommitted, add)).toEqual(
      PERSON_ERASED,
    );

    expect(await textsAbout(anna)).toEqual([]);
    expect(received).toEqual([]);
  });

  it("is not set in an entry of the company", async () => {
    expect(await runWhileUncommitted(eraseUncommitted, update)).toEqual(
      PERSON_ERASED,
    );

    expect(await textsAbout(anna)).toEqual([]);
    expect(await storedEntry(entry)).toMatchObject({
      text: "Asked for a quote",
      personId: null,
    });
    expect(received).toEqual([]);
  });

  it("does not get back an entry that is open in a form", async () => {
    entry = await seedEntry(world.orgA, {
      companyId: northwind,
      personId: anna,
    });

    expect(await runWhileUncommitted(eraseUncommitted, update)).toMatchObject({
      success: false,
    });

    expect(await storedEntry(entry)).toBeNull();
    expect(await textsAbout(anna)).toEqual([]);
    expect(received).toEqual([]);
  });
});

describe("the removal of the data of a person", () => {
  it("takes away an entry that is being added", async () => {
    expect(
      await runWhileUncommitted(async (tx) => {
        await lockPerson(tx, { organizationId: world.orgA }, anna);
        await tx.contactEntry.create({
          data: {
            ...FIELDS,
            organizationId: world.orgA,
            occurredAt: NOW,
            authorName: "marek",
            personId: anna,
          },
        });
      }, erase),
    ).toEqual({ success: true });

    expect(await textsAbout(anna)).toEqual([]);
  });

  it("takes away an entry in which the person is being set", async () => {
    expect(
      await runWhileUncommitted(async (tx) => {
        await lockPerson(tx, { organizationId: world.orgA }, anna);
        await tx.contactEntry.updateMany({
          where: { id: entry },
          data: { personId: anna },
        });
      }, erase),
    ).toEqual({ success: true });

    expect(await storedEntry(entry)).toBeNull();
  });

  it.each([
    ["a new entry", () => add()],
    ["a changed entry", () => update()],
  ])(
    "at the same moment as %s leaves no entry, in any order",
    async (_name, save) => {
      for (let round = 0; round < 8; round += 1) {
        anna = await seedPerson(world.orgA, ANNA);
        entry = await seedEntry(world.orgA, { companyId: northwind });
        const calls = round % 2 === 0 ? [erase, save] : [save, erase];

        const results = await Promise.all(calls.map((call) => call()));

        const [erased, saved] =
          round % 2 === 0 ? results : results.toReversed();
        expect(erased).toEqual({ success: true });
        expect([
          { success: true },
          { success: true, data: { id: expect.any(String) } },
          PERSON_ERASED,
        ]).toContainEqual(saved);
        expect(await textsAbout(anna)).toEqual([]);
      }
    },
  );
});
