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
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import { storedEntries } from "./entries-fixture";
import {
  ASSIGNEE_NOT_MEMBER,
  LATE_EVENING,
  REASON_NOT_FOUND,
  seedReason,
  setTimezone,
  storedFollowUps,
} from "./follow-ups-fixture";
import { ANNA, contactsTables, seedPerson } from "./people-fixture";

let world: World;
let northwind: string;
let anna: string;
let quoteSent: string;

const add = (followUp: object | undefined, fields: object = {}) =>
  addEntryCommand({
    kind: "call",
    text: "Asked for a quote",
    companyId: northwind,
    personId: anna,
    ...fields,
    ...(followUp && {
      followUp: {
        dueOn: "2027-03-02",
        reasonId: null,
        note: null,
        ...followUp,
      },
    }),
  });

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
  vi.useFakeTimers({ toFake: ["Date"], now: LATE_EVENING });
  world = await createWorld();
  await setTimezone(world.orgA, "Europe/Warsaw");
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  quoteSent = await seedReason(world.orgA, "Quote sent");
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an entry with a day to come back on", () => {
  it("saves a follow-up about the same company and person", async () => {
    const result = await add({ reasonId: quoteSent, note: " Secret note " });

    expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
    expect(await storedEntries(world.orgA)).toMatchObject([
      { id: result.data?.id, companyId: northwind, personId: anna },
    ]);
    const followUps = await storedFollowUps(world.orgA);
    expect(followUps).toMatchObject([
      {
        companyId: northwind,
        personId: anna,
        dueOn: new Date("2027-03-02T00:00:00.000Z"),
        reasonId: quoteSent,
        note: "Secret note",
        assigneeId: world.marek.id,
        createdById: world.marek.id,
        closedAt: null,
        outcome: null,
      },
    ]);
    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.entry-added",
        payload: {
          entryId: result.data?.id,
          companyId: northwind,
          personId: anna,
          kind: "call",
        },
      }),
      expect.objectContaining({
        name: "contacts.follow-up-added",
        payload: {
          followUpId: followUps[0]?.id,
          companyId: northwind,
          personId: anna,
        },
      }),
    ]);
    expect(audits).toMatchObject([
      { action: "contacts.entry-added", entityId: result.data?.id },
      { action: "contacts.follow-up-added", entityId: followUps[0]?.id },
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("Secret");
  });

  it("gives the follow-up only the company or the person it has itself", async () => {
    await add({ dueOn: "2027-03-03" }, { personId: null });
    await add({ dueOn: "2027-03-04" }, { companyId: null });

    expect(await storedFollowUps(world.orgA)).toMatchObject([
      { companyId: northwind, personId: null },
      { companyId: null, personId: anna },
    ]);
  });

  it("gives it to the chosen member or to nobody", async () => {
    await add({ dueOn: "2027-03-03", assigneeId: world.olga.id });
    await add({ dueOn: "2027-03-04", assigneeId: null });

    expect(await storedFollowUps(world.orgA)).toMatchObject([
      { assigneeId: world.olga.id },
      { assigneeId: null },
    ]);
  });

  it("without the day saves only the entry", async () => {
    expect(await add(undefined)).toMatchObject({ success: true });

    expect(await storedFollowUps(world.orgA)).toEqual([]);
    expect(received).toHaveLength(1);
  });
});

describe("an entry whose follow-up is refused is not saved", () => {
  it.each(["2027-03-01", "2032-03-03"])("for the day %s", async (dueOn) => {
    await expectRefused(() => add({ dueOn }), INVALID_INPUT);
  });

  it("for a reason or an assignee of another organization", async () => {
    const foreign = await seedReason(world.orgB, "Foreign");

    for (const reasonId of [foreign, UNKNOWN_ID]) {
      await expectRefused(() => add({ reasonId }), REASON_NOT_FOUND);
    }
    await expectRefused(
      () => add({ assigneeId: world.celina.id }),
      ASSIGNEE_NOT_MEMBER,
    );
  });

  it.each([
    [{ companyId: UNKNOWN_ID }],
    [{ note: "x".repeat(501) }],
    [{ dueOn: "tomorrow" }],
    [{ reasonId: undefined }],
  ])("for the fields %j", async (followUp) => {
    await expectRefused(() => add(followUp), INVALID_INPUT);
  });

  it("when its own company is not there", async () => {
    await expectRefused(
      () => add({}, { companyId: UNKNOWN_ID }),
      COMPANY_NOT_FOUND,
    );
  });

  it.each(["contact_follow_ups", "contact_entries"] as const)(
    "when the database refuses a row of %s",
    async (table) => {
      await refuseWrites(table, "INSERT");

      await expectRefused(() => add({}), SAVE_FAILED);
    },
  );
});
