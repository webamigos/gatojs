import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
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
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import { addFollowUpReasonsCommand } from "../services/commands/add-follow-up-reasons-command";
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import { deleteFollowUpReasonCommand } from "../services/commands/delete-follow-up-reason-command";
import { saveFollowUpReasonCommand } from "../services/commands/save-follow-up-reason-command";
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  NOW,
  received,
  recordTraces,
  refuseCommitsOf,
  SAVE_FAILED,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { CLOSED, seedFollowUp, seedReason } from "./follow-ups-fixture";
import { contactsTables } from "./people-fixture";
import {
  jobsInstalled,
  queue,
  queuedJobs,
  queueJobOfEvents,
  refusedJobs,
  refuseJobs,
} from "./queue-fixture";

const JOB = { job: "probe.contacts-changed" };
const PLAN = { dueOn: "2027-03-10", reasonId: null, note: null };

let world: World;
let companyId: string;
let id: string;
let reason: string;

const closeWithMore = () =>
  closeFollowUpCommand({
    id,
    version: SAVED_VERSION,
    outcome: "done",
    entry: { kind: "call", text: "Called" },
    next: { dueOn: "2027-03-20", note: null },
  });
const addEntryWithFollowUp = () =>
  addEntryCommand({
    kind: "call",
    text: "Signed",
    companyId,
    personId: null,
    followUp: PLAN,
  });

type Write = [
  string,
  "contact_follow_ups" | "contact_follow_up_reasons",
  () => Promise<unknown>,
  object[],
];

const WRITES: Write[] = [
  [
    "adding a follow-up",
    "contact_follow_ups",
    () => addFollowUpCommand({ ...PLAN, companyId, personId: null }),
    [JOB],
  ],
  [
    "adding an entry with a follow-up",
    "contact_follow_ups",
    addEntryWithFollowUp,
    [JOB, JOB],
  ],
  [
    "changing a follow-up",
    "contact_follow_ups",
    () =>
      updateFollowUpCommand({
        ...PLAN,
        id,
        version: SAVED_VERSION,
        note: "Changed",
        assigneeId: null,
      }),
    [JOB],
  ],
  [
    "closing a follow-up with an entry and the next one",
    "contact_follow_ups",
    closeWithMore,
    [JOB, JOB, JOB],
  ],
  [
    "saving a new reason",
    "contact_follow_up_reasons",
    () => saveFollowUpReasonCommand({ name: "Late" }),
    [JOB],
  ],
  [
    "renaming a reason",
    "contact_follow_up_reasons",
    () => saveFollowUpReasonCommand({ id: reason, name: "Late" }),
    [JOB],
  ],
  [
    "adding two reasons",
    "contact_follow_up_reasons",
    () => addFollowUpReasonsCommand({ names: ["Late", "Later"] }),
    [JOB, JOB],
  ],
  [
    "deleting a reason",
    "contact_follow_up_reasons",
    () => deleteFollowUpReasonCommand({ id: reason }),
    [JOB],
  ],
];

beforeAll(() => {
  recordTraces();
  queueJobOfEvents([
    "contacts.entry-added",
    "contacts.follow-up-added",
    "contacts.follow-up-updated",
    "contacts.follow-up-closed",
    "contacts.follow-up-reason-saved",
    "contacts.follow-up-reason-deleted",
  ]);
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  companyId = await seedCompany(world.orgA, "Northwind");
  reason = await seedReason(world.orgA, "No answer");
  id = await seedFollowUp(world.orgA, "2027-03-10", { companyId });
  await seedFollowUp(world.orgA, "2027-02-10", {
    companyId,
    reasonId: reason,
    ...CLOSED,
  });
  await signInAs(world.olga, world.orgA);
  forgetTraces();
  refuseJobs();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

it.each(WRITES)(
  "%s saves nothing when the job of its event cannot be queued",
  async (_name, _table, write) => {
    const before = await contactsTables();

    expect(await write()).toEqual(SAVE_FAILED);

    expect(refusedJobs).toHaveLength(1);
    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  },
);

it.skipIf(!jobsInstalled).each([
  ["closing a follow-up", "contacts.follow-up-closed", closeWithMore],
  ["closing a follow-up", "contacts.entry-added", closeWithMore],
  ["closing a follow-up", "contacts.follow-up-added", closeWithMore],
  ["adding an entry", "contacts.entry-added", addEntryWithFollowUp],
  ["adding an entry", "contacts.follow-up-added", addEntryWithFollowUp],
])(
  "%s saves nothing when only the job of %s cannot be queued",
  async (_name, event, write) => {
    queue.refuses = false;
    queue.refusesOnly = event;
    const before = await contactsTables();

    expect(await write()).toEqual(SAVE_FAILED);

    expect(refusedJobs).toEqual([event]);
    expect(await queuedJobs()).toEqual([]);
    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  },
);

it.skipIf(!jobsInstalled).each(WRITES)(
  "%s leaves no job and no event when the commit fails after the events",
  async (_name, table, write, jobs) => {
    queue.refuses = false;
    const before = await contactsTables();
    await refuseCommitsOf(table);

    expect(await write()).toEqual(SAVE_FAILED);

    expect(await queuedJobs()).toEqual([]);
    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);

    await allowWrites();
    expect(await write()).toMatchObject({ success: true });
    expect(await queuedJobs()).toEqual(jobs);
    expect(received).toHaveLength(jobs.length);
  },
);
