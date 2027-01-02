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
import { updateEntryCommand } from "../services/commands/update-entry-command";
import {
  audits,
  COMPANY_NOT_FOUND,
  createWorld,
  DENIED,
  forgetTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  PERSON_ERASED,
  PERSON_NOT_FOUND,
  RECORD_CHANGED,
  received,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import { seedEntry, storedEntry } from "./entries-fixture";
import { ANNA, contactsTables, ERASED, seedPerson } from "./people-fixture";

const OCCURRED = "2027-02-20T14:30:15.250Z";

let world: World;
let northwind: string;
let anna: string;
let ofMarek: string;

function update(fields: object = {}, id = ofMarek) {
  return updateEntryCommand({
    id,
    version: SAVED_VERSION,
    kind: "note",
    text: "Asked for a quote",
    companyId: northwind,
    personId: null,
    ...fields,
  });
}

function seed(fields: Parameters<typeof seedEntry>[1] = {}) {
  return seedEntry(world.orgA, {
    companyId: northwind,
    authorId: world.marek.id,
    occurredAt: new Date(OCCURRED),
    ...fields,
  });
}

async function expectRefused(
  fields: object,
  answer: object,
  id = ofMarek,
): Promise<void> {
  const before = await contactsTables();

  expect(await update(fields, id)).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

function changedFields(): unknown[] {
  return received.map(
    ({ payload }) => (payload as { changedFields: unknown }).changedFields,
  );
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  ofMarek = await seed();
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("changing an entry of the history of contact", () => {
  it("saves the new values and keeps the author and the rest", async () => {
    expect(
      await update({
        kind: "meeting",
        text: " Signed\nthe contract ",
        occurredAt: "2027-02-21T08:00:00.000Z",
        companyId: null,
        personId: anna,
      }),
    ).toEqual({ success: true });

    expect(await storedEntry(ofMarek)).toEqual({
      id: ofMarek,
      organizationId: world.orgA,
      kind: "meeting",
      text: "Signed\nthe contract",
      occurredAt: new Date("2027-02-21T08:00:00.000Z"),
      companyId: null,
      personId: anna,
      authorId: world.marek.id,
      authorName: "marek",
      source: "user",
      createdAt: SAVED_AT,
      updatedAt: new Date("2027-03-01T10:00:00.000Z"),
    });
    expect(changedFields()).toEqual([
      ["kind", "text", "occurredAt", "companyId", "personId"],
    ]);
  });

  it("without a time keeps the saved moment with its milliseconds", async () => {
    expect(await update({ text: "Signed" })).toEqual({ success: true });

    expect(await storedEntry(ofMarek)).toMatchObject({
      text: "Signed",
      occurredAt: new Date("2027-02-20T14:30:15.250Z"),
    });
    expect(changedFields()).toEqual([["text"]]);
  });

  it("takes the person away and leaves the company", async () => {
    const id = await seed({ personId: anna });

    expect(await update({ personId: null }, id)).toEqual({ success: true });

    expect(await storedEntry(id)).toMatchObject({
      companyId: northwind,
      personId: null,
    });
    expect(changedFields()).toEqual([["personId"]]);
  });

  it("counts a change of one millisecond of the time", async () => {
    expect(await update({ occurredAt: "2027-02-20T14:30:15.251Z" })).toEqual({
      success: true,
    });

    expect(await storedEntry(ofMarek)).toMatchObject({
      occurredAt: new Date("2027-02-20T14:30:15.251Z"),
    });
    expect(changedFields()).toEqual([["occurredAt"]]);
  });

  it("sends the names of the changed fields and never the text", async () => {
    await update({ text: "Signed the contract" });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.entry-updated",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: {
          entryId: ofMarek,
          companyId: northwind,
          personId: null,
          changedFields: ["text"],
        },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.entry-updated",
        entityType: "contacts.entry",
        entityId: ofMarek,
        newData: {
          companyId: northwind,
          personId: null,
          changedFields: ["text"],
        },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(/quote|contract/);
  });

  it.each([{}, { text: "  Asked for a quote " }, { occurredAt: OCCURRED }])(
    "to the same values changes nothing and sends nothing, case %#",
    async (fields) => {
      await expectRefused(fields, { success: true });
    },
  );
});

describe("the author of an entry", () => {
  it("is the only member who may change it", async () => {
    const ofOlga = await seed({
      authorId: world.olga.id,
      authorName: "olga",
    });
    const ofNobody = await seed({ authorId: null, authorName: "marek" });

    for (const id of [ofOlga, ofNobody]) {
      await expectRefused({ text: "Signed" }, DENIED, id);
    }
  });

  it("stays the same when an owner changes the entry of a member", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await update({ text: "Signed" })).toEqual({ success: true });

    expect(await storedEntry(ofMarek)).toMatchObject({
      text: "Signed",
      authorId: world.marek.id,
      authorName: "marek",
    });
  });

  it("is not needed for an owner", async () => {
    const ofNobody = await seed({ authorId: null, authorName: "Ewa" });
    await signInAs(world.olga, world.orgA);

    expect(await update({ text: "Signed" }, ofNobody)).toEqual({
      success: true,
    });
    expect(await storedEntry(ofNobody)).toMatchObject({
      text: "Signed",
      authorId: null,
      authorName: "Ewa",
    });
  });
});

describe("an entry changed by somebody else in the meantime", () => {
  it("is not overwritten by an old form", async () => {
    await expectRefused(
      { text: "Signed", version: "2027-03-01T08:00:00.000Z" },
      RECORD_CHANGED,
    );
  });

  it("is saved once when two forms are sent at the same moment", async () => {
    const results = await Promise.all([
      update({ text: "First" }),
      update({ text: "Second" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(await storedEntry(ofMarek)).toMatchObject({
      text: results[0]?.success ? "First" : "Second",
    });
    expect(received).toHaveLength(1);
  });
});

describe("a change that is refused", () => {
  it.each([
    { id: "entry" },
    { version: "yesterday" },
    { version: undefined },
    { companyId: null, personId: null },
    { companyId: undefined },
    { kind: "sms" },
    { text: " " },
    { text: "x".repeat(5001) },
    { text: "a\u0000b" },
    { occurredAt: "2027-03-03T00:00:00.000Z" },
    { occurredAt: "2027-03-02T10:00:00.001Z" },
    { occurredAt: "" },
    { authorId: UNKNOWN_ID },
    { authorName: "Somebody else" },
  ])("has a wrong input, case %#", async (fields) => {
    await expectRefused(fields, INVALID_INPUT);
  });

  it("is of an unknown entry, or of one of another organization", async () => {
    const foreign = await seedEntry(world.orgB, {
      companyId: await seedCompany(world.orgB, "Foreign"),
      authorId: world.marek.id,
    });

    for (const user of [world.marek, world.olga]) {
      await signInAs(user, world.orgA);
      for (const id of [foreign, UNKNOWN_ID]) {
        await expectRefused({ text: "Signed" }, NOT_FOUND, id);
      }
    }
  });

  it("moves the entry to an archived or a foreign company", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });
    const foreign = await seedCompany(world.orgB, "Foreign");

    for (const companyId of [archived, foreign, UNKNOWN_ID]) {
      await expectRefused({ companyId }, COMPANY_NOT_FOUND);
    }
  });

  it("moves the entry to an archived, a foreign or an erased person", async () => {
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
    });
    const foreign = await seedPerson(world.orgB, ANNA);
    const erased = await seedPerson(world.orgA, ERASED);

    for (const personId of [archived, foreign, UNKNOWN_ID]) {
      await expectRefused({ personId }, PERSON_NOT_FOUND);
    }
    await expectRefused({ personId: erased }, PERSON_ERASED);
  });
});

describe("an entry about an archived record", () => {
  let oldCompany: string;
  let oldPerson: string;

  beforeEach(async () => {
    oldCompany = await seedCompany(world.orgA, "Old", { archivedAt: SAVED_AT });
    oldPerson = await seedPerson(world.orgA, { ...ANNA, archivedAt: SAVED_AT });
  });

  it("is changed when the other one is active, and is not moved", async () => {
    const withPerson = { companyId: oldCompany, personId: anna };
    const withCompany = { companyId: northwind, personId: oldPerson };

    for (const about of [withPerson, withCompany]) {
      const id = await seed(about);

      expect(await update({ ...about, text: "Signed" }, id)).toEqual({
        success: true,
      });
      expect(await storedEntry(id)).toMatchObject({ ...about, text: "Signed" });
    }
  });

  it("checks a new person although the company stays archived", async () => {
    const id = await seed({ companyId: oldCompany, personId: anna });
    const foreign = await seedPerson(world.orgB, ANNA);

    await expectRefused(
      { companyId: oldCompany, personId: foreign },
      PERSON_NOT_FOUND,
      id,
    );
  });

  it("is not found when nobody active is left in it", async () => {
    const both = { companyId: oldCompany, personId: oldPerson };
    const onlyCompany = { companyId: oldCompany, personId: null };
    const onlyPerson = { companyId: null, personId: oldPerson };

    for (const about of [both, onlyCompany, onlyPerson]) {
      const id = await seed(about);
      await expectRefused({ ...about, text: "Signed" }, NOT_FOUND, id);
    }
  });
});
