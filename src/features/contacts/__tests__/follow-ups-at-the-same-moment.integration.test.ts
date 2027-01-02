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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { pause } from "@/test/integration/pause";
import { addEntryCommand } from "../services/commands/add-entry-command";
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import { lockPerson } from "../services/person-lock";
import {
  createWorld,
  forgetTraces,
  NOT_FOUND,
  NOW,
  PERSON_ERASED,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { storedEntries } from "./entries-fixture";
import {
  notesAbout,
  seedFollowUp,
  storedFollowUp,
  storedFollowUps,
} from "./follow-ups-fixture";
import {
  ANNA,
  NO_PERSONAL_DATA,
  runWhileUncommitted,
  seedPerson,
} from "./people-fixture";

const PLAN = { dueOn: "2027-03-10", reasonId: null, note: "About Anna" };

let world: World;
let northwind: string;
let anna: string;
let followUp: string;

const erase = () => erasePersonCommand({ id: anna, typedName: "Nowak" });
const add = () =>
  addFollowUpCommand({ ...PLAN, companyId: northwind, personId: anna });
const addWithEntry = () =>
  addEntryCommand({
    kind: "call",
    text: "Called Anna",
    companyId: northwind,
    personId: anna,
    followUp: PLAN,
  });
const update = () =>
  updateFollowUpCommand({
    ...PLAN,
    id: followUp,
    version: SAVED_VERSION,
    assigneeId: null,
  });
const close = () =>
  closeFollowUpCommand({
    id: followUp,
    version: SAVED_VERSION,
    outcome: "done",
    entry: { kind: "call", text: "Called Anna" },
    next: { dueOn: "2027-03-20", note: "Call Anna again" },
  });

// WHY: the follow-ups are not deleted yet, so a command that does not wait for the lock still
// finds its row and saves something about a person whose data is going away.
async function startErasing(tx: DataScopeClient): Promise<void> {
  await lockPerson(tx, { organizationId: world.orgA }, anna);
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

async function eraseUncommitted(tx: DataScopeClient): Promise<void> {
  await startErasing(tx);
  await tx.followUp.deleteMany({ where: { personId: anna } });
}

async function untilWaiting(count: number): Promise<"waits"> {
  const deadline = performance.now() + 10_000;
  while (performance.now() < deadline) {
    const [row] = await withoutTenantScope(
      "test: who waits",
      () => prisma.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((row?.waiting ?? 0) >= count) {
      return "waits";
    }
    await pause(25);
  }
  throw new Error(`fewer than ${count} commands wait`);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  followUp = await seedFollowUp(world.orgA, "2027-03-05", {
    companyId: northwind,
    personId: anna,
  });
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a person whose data is being removed", () => {
  it.each([
    ["a follow-up", add],
    ["an entry with a follow-up", addWithEntry],
  ])("gets no new %s", async (_name, save) => {
    expect(await runWhileUncommitted(eraseUncommitted, save)).toEqual(
      PERSON_ERASED,
    );

    expect(await storedFollowUps(world.orgA)).toEqual([]);
    expect(await storedEntries(world.orgA)).toEqual([]);
    expect(received).toEqual([]);
  });

  it.each([
    ["changed", update],
    ["closed", close],
  ])("has no follow-up that can still be %s", async (_name, save) => {
    expect(await runWhileUncommitted(eraseUncommitted, save)).toEqual(
      NOT_FOUND,
    );

    expect(await storedFollowUps(world.orgA)).toEqual([]);
    expect(await storedEntries(world.orgA)).toEqual([]);
    expect(received).toEqual([]);
  });

  it.each([
    ["a change", update],
    ["closing", close],
  ])("makes %s wait until the removal ends", async (_name, save) => {
    expect(await runWhileUncommitted(startErasing, save)).toEqual(NOT_FOUND);

    expect(await storedFollowUps(world.orgA)).toMatchObject([
      { id: followUp, note: null, closedAt: null },
    ]);
    expect(await storedEntries(world.orgA)).toEqual([]);
    expect(received).toEqual([]);
  });
});

describe("the removal of the data of a person", () => {
  it("takes away a follow-up that is being added", async () => {
    expect(
      await runWhileUncommitted(async (tx) => {
        await lockPerson(tx, { organizationId: world.orgA }, anna);
        await tx.followUp.create({
          data: {
            organizationId: world.orgA,
            personId: anna,
            companyId: northwind,
            dueOn: new Date("2027-03-10T00:00:00.000Z"),
            note: "About Anna",
          },
        });
      }, erase),
    ).toEqual({ success: true });

    expect(await notesAbout(anna)).toEqual([]);
  });

  it("takes away a follow-up that is being closed", async () => {
    expect(
      await runWhileUncommitted(async (tx) => {
        await lockPerson(tx, { organizationId: world.orgA }, anna);
        await tx.followUp.updateMany({
          where: { id: followUp },
          data: { closedAt: NOW, outcome: "done" },
        });
      }, erase),
    ).toEqual({ success: true });

    expect(await storedFollowUp(followUp)).toBeNull();
  });

  it.each([
    ["a new follow-up", () => add(), PERSON_ERASED],
    ["a changed follow-up", () => update(), NOT_FOUND],
    ["a closed follow-up with the next one", () => close(), NOT_FOUND],
  ])(
    "at the same moment as %s leaves no follow-up, in any order",
    async (_name, save, refused) => {
      for (let round = 0; round < 8; round += 1) {
        anna = await seedPerson(world.orgA, ANNA);
        followUp = await seedFollowUp(world.orgA, "2027-03-05", {
          companyId: northwind,
          personId: anna,
        });
        const calls = round % 2 === 0 ? [erase, save] : [save, erase];

        const results = await Promise.all(calls.map((call) => call()));

        const [erased, saved] =
          round % 2 === 0 ? results : results.toReversed();
        expect(erased).toEqual({ success: true });
        expect([
          { success: true },
          { success: true, data: { id: expect.any(String) } },
          refused,
        ]).toContainEqual(saved);
        expect(await notesAbout(anna)).toEqual([]);
      }
    },
  );
});

describe("a follow-up that somebody saves between the read and the write", () => {
  it.each([
    ["changed", { note: "First" }],
    ["closed", { closedAt: NOW, outcome: "cancelled" }],
  ])("as %s keeps that first save", async (_name, data) => {
    for (const save of [update, close]) {
      const id = await seedFollowUp(world.orgA, "2027-03-05", {
        companyId: northwind,
      });
      followUp = id;

      expect(
        await runWhileUncommitted(async (tx) => {
          await tx.followUp.updateMany({
            where: { id },
            data: { ...data, updatedAt: NOW },
          });
        }, save),
      ).toEqual(RECORD_CHANGED);

      expect(await storedFollowUp(id)).toMatchObject(data);
    }
    expect(await storedFollowUps(world.orgA)).toHaveLength(3);
    expect(await storedEntries(world.orgA)).toEqual([]);
    expect(received).toEqual([]);
  });
});

describe("a follow-up of a company without a person", () => {
  it("is changed while the change of another one still waits", async () => {
    const [held, free] = [
      await seedFollowUp(world.orgA, "2027-03-05", { companyId: northwind }),
      await seedFollowUp(world.orgA, "2027-03-05", { companyId: northwind }),
    ];
    const change = (id: string) =>
      updateFollowUpCommand({
        ...PLAN,
        id,
        version: SAVED_VERSION,
        assigneeId: null,
      });
    const written = Promise.withResolvers<void>();
    const end = Promise.withResolvers<void>();
    const other = withoutTenantScope("test: another request", () =>
      prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`
            SELECT id FROM contact_follow_ups WHERE id = ${held}::uuid FOR UPDATE`;
          written.resolve();
          await end.promise;
        },
        { timeout: 20_000 },
      ),
    );
    await Promise.race([written.promise, other]);

    const first = change(held);
    await untilWaiting(1);
    const second = change(free);
    const outcome = await Promise.race([second, untilWaiting(2)]).finally(
      () => {
        end.resolve();
      },
    );
    await other;

    expect(outcome).toEqual({ success: true });
    expect(await Promise.all([first, second])).toEqual([
      { success: true },
      { success: true },
    ]);
  });
});
