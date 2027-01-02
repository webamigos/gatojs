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
import { deleteEntryCommand } from "../services/commands/delete-entry-command";
import {
  allowWrites,
  audits,
  createWorld,
  DENIED,
  forgetTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  RECORD_CHANGED,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import { seedEntry, storedEntries, storedEntry } from "./entries-fixture";
import { ANNA, contactsTables, seedPerson } from "./people-fixture";

let world: World;
let northwind: string;
let anna: string;
let ofMarek: string;

const remove = (id: unknown = ofMarek, version: unknown = SAVED_VERSION) =>
  deleteEntryCommand({ id, version });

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
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  ofMarek = await seedEntry(world.orgA, {
    companyId: northwind,
    personId: anna,
    authorId: world.marek.id,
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

describe("deleting an entry of the history of contact", () => {
  it("removes only this entry", async () => {
    await seedEntry(world.orgA, {
      text: "Another",
      companyId: northwind,
      authorId: world.marek.id,
    });

    expect(await remove()).toEqual({ success: true });

    expect(await storedEntries(world.orgA)).toMatchObject([
      { text: "Another" },
    ]);
  });

  it("sends the ids and never the text", async () => {
    await remove();

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.entry-deleted",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { entryId: ofMarek, companyId: northwind, personId: anna },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.entry-deleted",
        entityType: "contacts.entry",
        entityId: ofMarek,
        newData: { companyId: northwind, personId: anna },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("quote");
  });

  it("is open to an owner for the entry of a member and of nobody", async () => {
    const ofNobody = await seedEntry(world.orgA, { companyId: northwind });
    await signInAs(world.olga, world.orgA);

    expect(await remove()).toEqual({ success: true });
    expect(await remove(ofNobody)).toEqual({ success: true });
    expect(await storedEntries(world.orgA)).toEqual([]);
  });

  it("works when only the person or only the company is archived", async () => {
    const old = { archivedAt: SAVED_AT };
    const withPerson = await seedEntry(world.orgA, {
      companyId: await seedCompany(world.orgA, "Old", old),
      personId: anna,
      authorId: world.marek.id,
    });
    const withCompany = await seedEntry(world.orgA, {
      companyId: northwind,
      personId: await seedPerson(world.orgA, { ...ANNA, ...old }),
      authorId: world.marek.id,
    });

    expect(await remove(withPerson)).toEqual({ success: true });
    expect(await remove(withCompany)).toEqual({ success: true });
  });

  it("three times at the same moment sends one event", async () => {
    const results = await Promise.all([remove(), remove(), remove()]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([
      NOT_FOUND,
      NOT_FOUND,
    ]);
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });
});

describe("a removal of an entry that is refused", () => {
  it("is of an entry of somebody else or of nobody", async () => {
    const ofOlga = await seedEntry(world.orgA, {
      companyId: northwind,
      authorId: world.olga.id,
      authorName: "olga",
    });
    const ofNobody = await seedEntry(world.orgA, { companyId: northwind });

    for (const id of [ofOlga, ofNobody]) {
      await expectRefused(() => remove(id), DENIED);
    }
  });

  it("comes from an old page", async () => {
    await expectRefused(
      () => remove(ofMarek, "2027-03-01T08:00:00.000Z"),
      RECORD_CHANGED,
    );
  });

  it("is of an unknown entry, or of one of another organization", async () => {
    const foreign = await seedEntry(world.orgB, {
      personId: await seedPerson(world.orgB, ANNA),
      authorId: world.marek.id,
    });

    for (const user of [world.marek, world.olga]) {
      await signInAs(user, world.orgA);
      await expectRefused(() => remove(foreign), NOT_FOUND);
      await expectRefused(() => remove(UNKNOWN_ID), NOT_FOUND);
    }
  });

  it("is of an entry whose company and person are both archived", async () => {
    const old = { archivedAt: SAVED_AT };
    const id = await seedEntry(world.orgA, {
      companyId: await seedCompany(world.orgA, "Old", old),
      personId: await seedPerson(world.orgA, { ...ANNA, ...old }),
      authorId: world.marek.id,
    });

    await expectRefused(() => remove(id), NOT_FOUND);
  });

  it("has a wrong input", async () => {
    for (const input of [
      {},
      null,
      { id: ofMarek },
      { id: "entry", version: SAVED_VERSION },
      { id: ofMarek, version: "yesterday" },
      { id: ofMarek, version: SAVED_VERSION, organizationId: world.orgA },
    ]) {
      await expectRefused(() => deleteEntryCommand(input), INVALID_INPUT);
    }
  });

  it("is refused by the database", async () => {
    await refuseWrites("contact_entries", "DELETE");

    await expectRefused(() => remove(), SAVE_FAILED);
    expect(await storedEntry(ofMarek)).not.toBeNull();
  });
});
