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
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  leaveOrganization,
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
import {
  ASSIGNEE_NOT_MEMBER,
  joinOrganization,
  LATE_EVENING,
  REASON_NOT_FOUND,
  seedFollowUp,
  seedReason,
  setTimezone,
  storedFollowUp,
} from "./follow-ups-fixture";
import { ANNA, contactsTables, seedPerson } from "./people-fixture";

const SAVED_DAY = "2027-03-10";

let world: World;
let northwind: string;
let anna: string;
let quoteSent: string;
let noAnswer: string;
let followUp: string;

function update(fields: object = {}) {
  return updateFollowUpCommand({
    id: followUp,
    version: SAVED_VERSION,
    dueOn: SAVED_DAY,
    reasonId: quoteSent,
    note: "Ask about the quote",
    assigneeId: world.marek.id,
    ...fields,
  });
}

async function expectUntouched(fields: object, answer: object): Promise<void> {
  const before = await contactsTables();

  expect(await update(fields)).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

const seedSaved = (dueOn: string, fields: object = {}) =>
  seedFollowUp(world.orgA, dueOn, {
    companyId: northwind,
    personId: anna,
    reasonId: quoteSent,
    note: "Ask about the quote",
    assigneeId: world.marek.id,
    createdById: world.marek.id,
    ...fields,
  });

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: LATE_EVENING });
  world = await createWorld();
  await setTimezone(world.orgA, "Europe/Warsaw");
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  quoteSent = await seedReason(world.orgA, "Quote sent");
  noAnswer = await seedReason(world.orgA, "No answer");
  followUp = await seedSaved(SAVED_DAY);
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("changing a follow-up", () => {
  it("saves the four fields and touches no other field or row", async () => {
    const other = await seedSaved("2027-03-11");
    await signInAs(world.olga, world.orgA);

    expect(
      await update({
        dueOn: "2027-03-02",
        reasonId: noAnswer,
        note: " Secret ",
        assigneeId: world.olga.id,
      }),
    ).toEqual({ success: true });

    expect(await storedFollowUp(followUp)).toEqual({
      id: followUp,
      organizationId: world.orgA,
      companyId: northwind,
      personId: anna,
      dueOn: new Date("2027-03-02T00:00:00.000Z"),
      reasonId: noAnswer,
      note: "Secret",
      assigneeId: world.olga.id,
      createdById: world.marek.id,
      closedAt: null,
      closedById: null,
      outcome: null,
      createdAt: SAVED_AT,
      updatedAt: new Date("2027-03-01T23:30:00.000Z"),
    });
    expect(await storedFollowUp(other)).toMatchObject({
      reasonId: quoteSent,
      updatedAt: SAVED_AT,
    });
    const payload = {
      companyId: northwind,
      personId: anna,
      changedFields: ["dueOn", "reasonId", "note", "assigneeId"],
    };
    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.follow-up-updated",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { followUpId: followUp, ...payload },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.follow-up-updated",
        entityType: "contacts.follow-up",
        entityId: followUp,
        newData: payload,
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("Secret");
  });

  it.each([
    [{ dueOn: "2027-03-11" }, ["dueOn"]],
    [{ reasonId: null }, ["reasonId"]],
    [{ note: "" }, ["note"]],
    [{ assigneeId: null }, ["assigneeId"]],
    [{ assigneeId: null, dueOn: "2027-03-11" }, ["dueOn", "assigneeId"]],
  ])("to %j names only what changed", async (fields, changedFields) => {
    expect(await update(fields)).toEqual({ success: true });

    expect(received).toHaveLength(1);
    expect(received[0]?.payload).toMatchObject({ changedFields });
  });

  it("empties the reason, the note and the assignee", async () => {
    await update({ reasonId: null, note: "  ", assigneeId: null });

    expect(await storedFollowUp(followUp)).toMatchObject({
      reasonId: null,
      note: null,
      assigneeId: null,
    });
  });

  it.each([[{}], [{ note: " Ask about the quote\n" }]])(
    "to the saved values %j succeeds and leaves no trace",
    async (fields) => {
      await expectUntouched(fields, { success: true });
    },
  );
});

describe("the day of a changed follow-up", () => {
  it.each(["2027-03-02", "2032-03-02"])("may become %s", async (dueOn) => {
    expect(await update({ dueOn })).toEqual({ success: true });

    expect(await storedFollowUp(followUp)).toMatchObject({
      dueOn: new Date(`${dueOn}T00:00:00.000Z`),
    });
  });

  it.each(["2027-03-01", "2032-03-03"])(
    "may not become %s, also with another change",
    async (dueOn) => {
      await expectUntouched({ dueOn }, INVALID_INPUT);
      await expectUntouched({ dueOn, note: "Changed" }, INVALID_INPUT);
    },
  );

  it("stays when it is a saved day that has passed", async () => {
    followUp = await seedSaved("2027-02-20");

    expect(await update({ dueOn: "2027-02-20", note: "Later" })).toEqual({
      success: true,
    });

    expect(await storedFollowUp(followUp)).toMatchObject({
      dueOn: new Date("2027-02-20T00:00:00.000Z"),
      note: "Later",
    });
    expect(received[0]?.payload).toMatchObject({ changedFields: ["note"] });
  });

  it("does not move from one day that has passed to another", async () => {
    followUp = await seedSaved("2027-02-20");

    await expectUntouched({ dueOn: "2027-02-21" }, INVALID_INPUT);
  });
});

describe("the reason and the assignee of a changed follow-up", () => {
  it("are of this organization", async () => {
    const foreign = await seedReason(world.orgB, "Foreign");

    for (const reasonId of [foreign, UNKNOWN_ID]) {
      await expectUntouched({ reasonId }, REASON_NOT_FOUND);
    }
    for (const assigneeId of [world.celina.id, UNKNOWN_ID]) {
      await expectUntouched({ assigneeId }, ASSIGNEE_NOT_MEMBER);
    }
  });

  it("keep a saved assignee who left the organization", async () => {
    const nina = await joinOrganization(world.orgA, "nina");
    followUp = await seedSaved(SAVED_DAY, { assigneeId: nina.id });
    await leaveOrganization(nina, world.orgA);

    expect(
      await update({ assigneeId: nina.id, note: "Who takes it over?" }),
    ).toEqual({ success: true });
    expect(await storedFollowUp(followUp)).toMatchObject({
      assigneeId: nina.id,
      note: "Who takes it over?",
    });
  });

  it("do not get a new assignee who left the organization", async () => {
    const nina = await joinOrganization(world.orgA, "nina");
    await leaveOrganization(nina, world.orgA);

    await expectUntouched({ assigneeId: nina.id }, ASSIGNEE_NOT_MEMBER);
  });
});

describe("a change of a follow-up is refused", () => {
  it.each([
    [{ id: "follow-up" }],
    [{ version: undefined }],
    [{ version: "yesterday" }],
    [{ dueOn: "2027-02-30" }],
    [{ note: "x".repeat(501) }],
    [{ note: undefined }],
    [{ assigneeId: undefined }],
    [{ companyId: UNKNOWN_ID }],
    [{ personId: null }],
    [{ outcome: "done" }],
  ])("with the fields %j", async (fields) => {
    await expectUntouched(fields, INVALID_INPUT);
  });

  it("by the database", async () => {
    await refuseWrites("contact_follow_ups");

    await expectUntouched({ note: "Changed" }, SAVE_FAILED);
  });
});
