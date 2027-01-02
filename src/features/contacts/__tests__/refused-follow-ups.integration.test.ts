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
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import {
  audits,
  createWorld,
  forgetTraces,
  NOT_FOUND,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  CLOSED,
  FOLLOW_UP_CLOSED,
  LATE_EVENING,
  seedFollowUp,
  storedFollowUp,
  storedFollowUps,
} from "./follow-ups-fixture";
import { storedEntries } from "./entries-fixture";
import { ANNA, contactsTables, ERASED, seedPerson } from "./people-fixture";

const OLD_VERSION = "2027-03-01T08:00:00.000Z";
const CLOSED_VERSION = "2027-03-01T23:30:00.000Z";

type Call = (id: string, version?: string) => Promise<unknown>;

const change: Call = (id, version = SAVED_VERSION) =>
  updateFollowUpCommand({
    id,
    version,
    dueOn: "2027-03-10",
    reasonId: null,
    note: "Changed",
    assigneeId: null,
  });
const keep: Call = (id, version = SAVED_VERSION) =>
  updateFollowUpCommand({
    id,
    version,
    dueOn: "2027-03-10",
    reasonId: null,
    note: null,
    assigneeId: null,
  });
const closeWithMore: Call = (id, version = SAVED_VERSION) =>
  closeFollowUpCommand({
    id,
    version,
    outcome: "done",
    entry: { kind: "call", text: "Called" },
    next: { dueOn: "2027-03-20", note: null },
  });
const cancel: Call = (id, version = SAVED_VERSION) =>
  closeFollowUpCommand({ id, version, outcome: "cancelled" });

const CALLS: [string, Call][] = [
  ["a change", change],
  ["a change of nothing", keep],
  ["closing as done", closeWithMore],
  ["cancelling", cancel],
];

let world: World;
let northwind: string;
let anna: string;

const seed = (fields: object, organizationId = world.orgA) =>
  seedFollowUp(organizationId, "2027-03-10", fields);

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
  await signInAs(world.olga, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(CALLS)("%s of a follow-up", (_name, call) => {
  it("does not find an unknown or a foreign one, with any version", async () => {
    const foreign = await seed(
      { companyId: await seedCompany(world.orgB, "Foreign") },
      world.orgB,
    );
    const foreignClosed = await seed(
      { companyId: await seedCompany(world.orgB, "Foreign 2"), ...CLOSED },
      world.orgB,
    );

    for (const id of [UNKNOWN_ID, foreign, foreignClosed]) {
      await expectRefused(() => call(id), NOT_FOUND);
      await expectRefused(() => call(id, OLD_VERSION), NOT_FOUND);
    }
  });

  it("does not find one of an archived company or person, also next to an active one", async () => {
    const archivedAt = SAVED_AT;
    const old = await seedCompany(world.orgA, "Old", { archivedAt });
    const ewa = await seedPerson(world.orgA, { firstName: "Ewa", archivedAt });
    const erased = await seedPerson(world.orgA, ERASED);

    for (const parties of [
      { companyId: old },
      { personId: ewa },
      { personId: erased },
      { companyId: old, personId: anna },
      { companyId: northwind, personId: ewa },
      { companyId: northwind, personId: erased },
    ]) {
      const open = await seed(parties);
      const closed = await seed({ ...parties, ...CLOSED });

      await expectRefused(() => call(open), NOT_FOUND);
      await expectRefused(() => call(open, OLD_VERSION), NOT_FOUND);
      await expectRefused(() => call(closed), NOT_FOUND);
    }
  });

  it("with an old version says that it changed, also when it is closed", async () => {
    const parties = { companyId: northwind, personId: anna };
    const open = await seed(parties);
    const closed = await seed({ ...parties, ...CLOSED });

    await expectRefused(() => call(open, OLD_VERSION), RECORD_CHANGED);
    await expectRefused(() => call(closed, OLD_VERSION), RECORD_CHANGED);
  });

  it.each(["done", "cancelled"])(
    "with the current version says that it is closed as %s",
    async (outcome) => {
      const closed = await seed({
        companyId: northwind,
        closedAt: SAVED_AT,
        outcome,
      });

      await expectRefused(() => call(closed), FOLLOW_UP_CLOSED);
    },
  );
});

describe("the button Done", () => {
  it("clicked again with the same form adds no second entry or follow-up", async () => {
    const id = await seed({ companyId: northwind });

    expect(await closeWithMore(id)).toEqual({ success: true });
    expect(await closeWithMore(id)).toEqual(RECORD_CHANGED);
    expect(await closeWithMore(id, CLOSED_VERSION)).toEqual(FOLLOW_UP_CLOSED);

    expect(await storedEntries(world.orgA)).toHaveLength(1);
    expect(await storedFollowUps(world.orgA)).toHaveLength(2);
    expect(received).toHaveLength(3);
  });

  it("clicked twice at the same moment works once", async () => {
    const id = await seed({ companyId: northwind, personId: anna });

    const results = await Promise.all([closeWithMore(id), closeWithMore(id)]);

    expect(results).toContainEqual({ success: true });
    expect(results).toContainEqual(RECORD_CHANGED);
    expect(await storedEntries(world.orgA)).toHaveLength(1);
    expect(await storedFollowUps(world.orgA)).toHaveLength(2);
    expect(received).toHaveLength(3);
  });
});

it("of two people who change one follow-up only the first does", async () => {
  const id = await seed({ companyId: northwind });

  expect(await change(id)).toEqual({ success: true });
  await signInAs(world.marek, world.orgA);
  expect(await keep(id)).toEqual(RECORD_CHANGED);

  expect(await storedFollowUp(id)).toMatchObject({ note: "Changed" });
  expect(received).toHaveLength(1);
});
