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
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  leaveOrganization,
  type Person,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { storedEntries } from "./entries-fixture";
import {
  joinOrganization,
  LATE_EVENING,
  seedFollowUp,
  seedReason,
  setTimezone,
  storedFollowUp,
  storedFollowUps,
} from "./follow-ups-fixture";
import { ANNA, contactsTables, seedPerson } from "./people-fixture";

const CALL = { kind: "call", text: " Secret of the call " };
const NEXT = { dueOn: "2027-03-10", note: " Secret of the note " };

let world: World;
let nina: Person;
let northwind: string;
let anna: string;
let quoteSent: string;
let followUp: string;

function close(fields: object = {}) {
  return closeFollowUpCommand({
    id: followUp,
    version: SAVED_VERSION,
    outcome: "done",
    ...fields,
  });
}

const seedOpen = (fields: object = {}) =>
  seedFollowUp(world.orgA, "2027-03-01", {
    companyId: northwind,
    personId: anna,
    reasonId: quoteSent,
    note: "Old note",
    assigneeId: world.marek.id,
    createdById: world.olga.id,
    ...fields,
  });

async function nextOf(fields: object) {
  followUp = await seedOpen(fields);
  expect(await close({ next: NEXT })).toEqual({ success: true });
  const rows = await storedFollowUps(world.orgA);
  return rows.filter(({ closedAt, dueOn }) => {
    return (
      closedAt === null && dueOn.toISOString() === "2027-03-10T00:00:00.000Z"
    );
  });
}

async function expectRefused(fields: object, answer: object): Promise<void> {
  const before = await contactsTables();

  expect(await close(fields)).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: LATE_EVENING });
  world = await createWorld();
  nina = await joinOrganization(world.orgA, "nina");
  await setTimezone(world.orgA, "Europe/Warsaw");
  await signInAs(nina, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  quoteSent = await seedReason(world.orgA, "Quote sent");
  followUp = await seedOpen();
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("closing a follow-up", () => {
  it.each(["done", "cancelled"])(
    "as %s sets who and when, and adds nothing",
    async (outcome) => {
      const other = await seedOpen();

      expect(await close({ outcome })).toEqual({ success: true });

      expect(await storedFollowUp(followUp)).toEqual({
        id: followUp,
        organizationId: world.orgA,
        companyId: northwind,
        personId: anna,
        dueOn: new Date("2027-03-01T00:00:00.000Z"),
        reasonId: quoteSent,
        note: "Old note",
        assigneeId: world.marek.id,
        createdById: world.olga.id,
        closedAt: new Date("2027-03-01T23:30:00.000Z"),
        closedById: nina.id,
        outcome,
        createdAt: SAVED_AT,
        updatedAt: new Date("2027-03-01T23:30:00.000Z"),
      });
      expect(await storedFollowUp(other)).toMatchObject({
        closedAt: null,
        updatedAt: SAVED_AT,
      });
      expect(await storedFollowUps(world.orgA)).toHaveLength(2);
      expect(await storedEntries(world.orgA)).toEqual([]);
      const newData = { companyId: northwind, personId: anna, outcome };
      expect(received).toEqual([
        expect.objectContaining({
          name: "contacts.follow-up-closed",
          organizationId: world.orgA,
          actorUserId: nina.id,
          payload: { followUpId: followUp, ...newData },
        }),
      ]);
      expect(audits).toEqual([
        expect.objectContaining({
          action: "contacts.follow-up-closed",
          entityType: "contacts.follow-up",
          entityId: followUp,
          newData,
        }),
      ]);
    },
  );

  it("adds a call of the person who closes and the next follow-up of the same assignee", async () => {
    expect(await close({ entry: CALL, next: NEXT })).toEqual({ success: true });

    const entries = await storedEntries(world.orgA);
    expect(entries).toMatchObject([
      {
        kind: "call",
        text: "Secret of the call",
        occurredAt: new Date("2027-03-01T23:30:00.000Z"),
        companyId: northwind,
        personId: anna,
        authorId: nina.id,
        authorName: "nina",
        source: "user",
      },
    ]);
    const followUps = await storedFollowUps(world.orgA);
    expect(followUps).toMatchObject([
      { id: followUp, outcome: "done", closedById: nina.id },
      {
        companyId: northwind,
        personId: anna,
        dueOn: new Date("2027-03-10T00:00:00.000Z"),
        reasonId: quoteSent,
        note: "Secret of the note",
        assigneeId: world.marek.id,
        createdById: nina.id,
        closedAt: null,
        closedById: null,
        outcome: null,
      },
    ]);
    expect(followUps).toHaveLength(2);
    const parties = { companyId: northwind, personId: anna };
    expect(received.map(({ name, payload }) => [name, payload])).toEqual([
      [
        "contacts.follow-up-closed",
        { followUpId: followUp, ...parties, outcome: "done" },
      ],
      [
        "contacts.entry-added",
        { entryId: entries[0]?.id, ...parties, kind: "call" },
      ],
      [
        "contacts.follow-up-added",
        { followUpId: followUps[1]?.id, ...parties },
      ],
    ]);
    expect(audits).toMatchObject([
      { action: "contacts.follow-up-closed" },
      { action: "contacts.entry-added" },
      { action: "contacts.follow-up-added" },
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("Secret");
  });

  it("adds only the entry, or only the next follow-up", async () => {
    await close({ entry: { kind: "note", text: "Alone" } });

    expect(await storedEntries(world.orgA)).toMatchObject([{ kind: "note" }]);
    expect(await storedFollowUps(world.orgA)).toHaveLength(1);

    followUp = await seedOpen();
    await close({ next: { dueOn: "2027-03-02", note: null } });

    expect(await storedEntries(world.orgA)).toHaveLength(1);
    expect(await storedFollowUps(world.orgA)).toHaveLength(3);
  });
});

describe("the next follow-up", () => {
  it("has no company, person or reason when the closed one had none", async () => {
    expect(await nextOf({ personId: null, reasonId: null })).toMatchObject([
      { companyId: northwind, personId: null, reasonId: null },
    ]);
  });

  it("is about the same person alone", async () => {
    expect(await nextOf({ companyId: null })).toMatchObject([
      { companyId: null, personId: anna },
    ]);
  });

  it("is for nobody when the closed one was for nobody", async () => {
    expect(await nextOf({ assigneeId: null })).toMatchObject([
      { assigneeId: null },
    ]);
  });

  it("is for the person who closes when the assignee left the organization", async () => {
    await leaveOrganization(world.marek, world.orgA);

    expect(await nextOf({})).toMatchObject([
      { assigneeId: nina.id, createdById: nina.id },
    ]);
    expect(await storedFollowUp(followUp)).toMatchObject({
      assigneeId: world.marek.id,
    });
  });

  it("is not for a former member who is only in another organization", async () => {
    expect(await nextOf({ assigneeId: world.celina.id })).toMatchObject([
      { assigneeId: nina.id },
    ]);
  });
});

describe("a follow-up stays open and nothing is added", () => {
  it.each(["2027-03-01", "2032-03-03"])(
    "when the next day is %s",
    async (dueOn) => {
      await expectRefused(
        { entry: CALL, next: { dueOn, note: null } },
        INVALID_INPUT,
      );
    },
  );

  it.each([
    [{ outcome: "cancelled", entry: CALL }],
    [{ outcome: "cancelled", next: NEXT }],
    [{ outcome: undefined }],
    [{ outcome: "open" }],
    [{ version: undefined }],
    [{ id: "follow-up" }],
    [{ entry: { kind: "call", text: "  " } }],
    [{ entry: { kind: "sms", text: "Hi" } }],
    [{ entry: { ...CALL, occurredAt: "2027-03-01T10:00:00.000Z" } }],
    [{ next: { note: "Without a day" } }],
    [{ next: { ...NEXT, note: "x".repeat(501) } }],
    [{ next: { ...NEXT, reasonId: null } }],
    [{ next: null }],
    [{ note: "New note" }],
  ])("with the fields %j", async (fields) => {
    await expectRefused(fields, INVALID_INPUT);
  });

  it.each([
    ["contact_entries", "INSERT"],
    ["contact_follow_ups", "INSERT"],
    ["contact_follow_ups", "UPDATE"],
  ] as const)("when the database refuses in %s an %s", async (table, write) => {
    await refuseWrites(table, write);

    await expectRefused({ entry: CALL, next: NEXT }, SAVE_FAILED);
  });
});
