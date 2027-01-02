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
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import {
  allowWrites,
  audits,
  COMPANY_NOT_FOUND,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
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
import {
  ASSIGNEE_NOT_MEMBER,
  joinOrganization,
  LATE_EVENING,
  REASON_NOT_FOUND,
  seedReason,
  setTimezone,
  storedFollowUp,
  storedFollowUps,
} from "./follow-ups-fixture";
import { ANNA, contactsTables, ERASED, seedPerson } from "./people-fixture";

let world: World;
let northwind: string;
let anna: string;
let quoteSent: string;

function add(fields: object = {}) {
  return addFollowUpCommand({
    dueOn: "2027-03-10",
    reasonId: null,
    note: null,
    companyId: northwind,
    personId: null,
    ...fields,
  });
}

async function addedRow(fields: object = {}) {
  const result = await add(fields);
  expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
  return storedFollowUp(result.data?.id ?? "");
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

describe("adding a follow-up", () => {
  it("saves every field, open, and for the person who adds it", async () => {
    const result = await add({
      dueOn: "2027-03-02",
      reasonId: quoteSent,
      note: "  Ask about\n\n the quote \n",
      personId: anna,
    });

    expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
    expect(await storedFollowUps(world.orgA)).toEqual([
      {
        id: result.data?.id,
        organizationId: world.orgA,
        companyId: northwind,
        personId: anna,
        dueOn: new Date("2027-03-02T00:00:00.000Z"),
        reasonId: quoteSent,
        note: "Ask about\n\n the quote",
        assigneeId: world.marek.id,
        createdById: world.marek.id,
        closedAt: null,
        closedById: null,
        outcome: null,
        createdAt: new Date("2027-03-01T23:30:00.000Z"),
        updatedAt: new Date("2027-03-01T23:30:00.000Z"),
      },
    ]);
  });

  it("is about a person alone too, and keeps no blank note", async () => {
    expect(
      await addedRow({ companyId: null, personId: anna, note: "  \n " }),
    ).toMatchObject({ companyId: null, personId: anna, note: null });
  });

  it("is for another member or for nobody when it says so", async () => {
    expect(await addedRow({ assigneeId: world.olga.id })).toMatchObject({
      assigneeId: world.olga.id,
      createdById: world.marek.id,
    });
    expect(await addedRow({ assigneeId: null })).toMatchObject({
      assigneeId: null,
      createdById: world.marek.id,
    });
  });

  it("sends one event and one entry of the log, both without the note", async () => {
    const { data } = await add({
      reasonId: quoteSent,
      note: "Secret of the customer",
      personId: anna,
    });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.follow-up-added",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { followUpId: data?.id, companyId: northwind, personId: anna },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.follow-up-added",
        entityType: "contacts.follow-up",
        entityId: data?.id,
        newData: { companyId: northwind, personId: anna },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("Secret");
  });
});

describe("the day of a new follow-up", () => {
  it.each(["2027-03-02", "2027-03-03", "2032-03-02"])(
    "may be %s in Warsaw",
    async (dueOn) => {
      expect(await addedRow({ dueOn })).toMatchObject({
        dueOn: new Date(`${dueOn}T00:00:00.000Z`),
      });
    },
  );

  it.each(["2027-03-01", "2026-03-02", "2032-03-03"])(
    "may not be %s in Warsaw",
    async (dueOn) => {
      await expectRefused({ dueOn }, INVALID_INPUT);
    },
  );

  it("is counted in the timezone of the organization, also west of UTC", async () => {
    vi.setSystemTime(new Date("2027-03-02T03:00:00.000Z"));
    await setTimezone(world.orgA, "America/New_York");

    await expectRefused({ dueOn: "2027-02-28" }, INVALID_INPUT);
    await expectRefused({ dueOn: "2032-03-02" }, INVALID_INPUT);
    expect(await addedRow({ dueOn: "2027-03-01" })).not.toBeNull();
    expect(await addedRow({ dueOn: "2032-03-01" })).not.toBeNull();
  });
});

describe("a new follow-up is refused", () => {
  it("about an archived or an unknown company", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });

    for (const companyId of [archived, UNKNOWN_ID]) {
      await expectRefused({ companyId }, COMPANY_NOT_FOUND);
      await expectRefused({ companyId, personId: anna }, COMPANY_NOT_FOUND);
    }
  });

  it("about an archived, an unknown or an erased person", async () => {
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
    });
    const erased = await seedPerson(world.orgA, ERASED);

    for (const personId of [archived, UNKNOWN_ID]) {
      await expectRefused({ personId }, PERSON_NOT_FOUND);
      await expectRefused({ companyId: null, personId }, PERSON_NOT_FOUND);
    }
    await expectRefused({ personId: erased }, PERSON_ERASED);
  });

  it("with an unknown reason", async () => {
    await expectRefused({ reasonId: UNKNOWN_ID }, REASON_NOT_FOUND);
  });

  it("for a person who is unknown or only in another organization", async () => {
    const wiktor = await joinOrganization(world.orgB, "wiktor");

    for (const assigneeId of [UNKNOWN_ID, world.celina.id, wiktor.id]) {
      await expectRefused({ assigneeId }, ASSIGNEE_NOT_MEMBER);
    }
  });

  it.each([
    [{ companyId: null }],
    [{ companyId: undefined }],
    [{ personId: undefined }],
    [{ companyId: "northwind" }],
    [{ dueOn: "2027-02-30" }],
    [{ dueOn: "" }],
    [{ dueOn: null }],
    [{ note: "x".repeat(501) }],
    [{ note: "a\u0000b" }],
    [{ reasonId: undefined }],
    [{ assigneeId: "marek" }],
    [{ organizationId: UNKNOWN_ID }],
    [{ outcome: "done" }],
  ])("with the fields %j", async (fields) => {
    await expectRefused(fields, INVALID_INPUT);
  });

  it("by the database", async () => {
    await refuseWrites("contact_follow_ups");

    await expectRefused({}, SAVE_FAILED);
  });
});
