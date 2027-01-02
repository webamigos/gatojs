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
import { addEntryCommand } from "../services/commands/add-entry-command";
import {
  allowWrites,
  audits,
  COMPANY_NOT_FOUND,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOW,
  PERSON_ERASED,
  PERSON_NOT_FOUND,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import { storedEntries, storedEntry } from "./entries-fixture";
import { ANNA, contactsTables, ERASED, seedPerson } from "./people-fixture";

let world: World;
let northwind: string;
let anna: string;

function add(fields: object = {}) {
  return addEntryCommand({
    kind: "call",
    text: "Asked for a quote",
    companyId: northwind,
    personId: null,
    ...fields,
  });
}

async function expectRefused(fields: object, answer: object): Promise<void> {
  const before = await contactsTables();

  expect(await add(fields)).toEqual(answer);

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
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("adding an entry to the history of contact", () => {
  it("saves the author, the source and the moment of saving", async () => {
    const result = await add({ text: "  First line\n\n  Second line \n" });

    expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
    expect(await storedEntry(result.data?.id ?? "")).toEqual({
      id: result.data?.id,
      organizationId: world.orgA,
      kind: "call",
      text: "First line\n\n  Second line",
      occurredAt: new Date("2027-03-01T10:00:00.000Z"),
      companyId: northwind,
      personId: null,
      authorId: world.marek.id,
      authorName: "marek",
      source: "user",
      createdAt: new Date("2027-03-01T10:00:00.000Z"),
      updatedAt: new Date("2027-03-01T10:00:00.000Z"),
    });
  });

  it("is about a person, or about a company and a person", async () => {
    expect(await add({ companyId: null, personId: anna })).toMatchObject({
      success: true,
    });
    expect(await add({ text: "Both", personId: anna })).toMatchObject({
      success: true,
    });

    expect(await storedEntries(world.orgA)).toMatchObject([
      { text: "Asked for a quote", companyId: null, personId: anna },
      { text: "Both", companyId: northwind, personId: anna },
    ]);
  });

  it.each(["note", "call", "meeting", "email"])(
    "has the kind %s",
    async (kind) => {
      expect(await add({ kind })).toMatchObject({ success: true });
      expect(await storedEntries(world.orgA)).toMatchObject([{ kind }]);
    },
  );

  it.each([
    ["2027-02-20T14:30:15.250Z", "2027-02-20T14:30:15.250Z"],
    ["2027-02-20T15:30:00+01:00", "2027-02-20T14:30:00.000Z"],
    ["2027-03-02T10:00:00.000Z", "2027-03-02T10:00:00.000Z"],
  ])("with the time %s is saved at %s", async (occurredAt, saved) => {
    expect(await add({ occurredAt })).toMatchObject({ success: true });
    expect(await storedEntries(world.orgA)).toMatchObject([
      { occurredAt: new Date(saved) },
    ]);
  });

  it("takes a text of 5000 characters", async () => {
    expect(await add({ text: "x".repeat(5000) })).toMatchObject({
      success: true,
    });
  });

  it("keeps a text that looks like HTML as typed", async () => {
    await add({ text: "<b>x</b>" });

    expect(await storedEntries(world.orgA)).toMatchObject([
      { text: "<b>x</b>" },
    ]);
  });

  it("tells other modules and the log who it is about, and never the text", async () => {
    const result = await add({ personId: anna });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.entry-added",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: {
          entryId: result.data?.id,
          companyId: northwind,
          personId: anna,
          kind: "call",
        },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.entry-added",
        entityType: "contacts.entry",
        entityId: result.data?.id,
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        newData: { companyId: northwind, personId: anna, kind: "call" },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("quote");
  });
});

describe("an entry that is refused", () => {
  it.each([
    { companyId: null, personId: null },
    { companyId: undefined },
    { personId: undefined },
    { companyId: "northwind" },
    { personId: "anna" },
    { kind: "sms" },
    { kind: undefined },
    { text: "" },
    { text: " \n\t " },
    { text: undefined },
    { text: "x".repeat(5001) },
    { text: "a\u0000b" },
    { occurredAt: "2027-03-03T00:00:00.000Z" },
    { occurredAt: "2027-03-02T10:00:00.001Z" },
    { occurredAt: "2027-03-01" },
    { occurredAt: "yesterday" },
    { occurredAt: null },
    { authorName: "Somebody else" },
    { source: "mailbox" },
    { organizationId: UNKNOWN_ID },
  ])("has a wrong input, case %#", async (fields) => {
    await expectRefused(fields, INVALID_INPUT);
  });

  it("is about an archived, a foreign or an unknown company", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });
    const foreign = await seedCompany(world.orgB, "Foreign");

    for (const companyId of [archived, foreign, UNKNOWN_ID]) {
      await expectRefused({ companyId }, COMPANY_NOT_FOUND);
      await expectRefused({ companyId, personId: anna }, COMPANY_NOT_FOUND);
    }
  });

  it("is about an archived, a foreign or an unknown person", async () => {
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
    });
    const foreign = await seedPerson(world.orgB, ANNA);
    const foreignErased = await seedPerson(world.orgB, ERASED);

    for (const personId of [archived, foreign, foreignErased, UNKNOWN_ID]) {
      await expectRefused({ personId }, PERSON_NOT_FOUND);
      await expectRefused({ companyId: null, personId }, PERSON_NOT_FOUND);
    }
  });

  it("is about a person whose data was removed", async () => {
    const erased = await seedPerson(world.orgA, ERASED);

    await expectRefused({ personId: erased }, PERSON_ERASED);
    await expectRefused({ companyId: null, personId: erased }, PERSON_ERASED);
  });

  it("is refused by the database", async () => {
    await refuseWrites("contact_entries");

    await expectRefused({}, SAVE_FAILED);
  });
});
