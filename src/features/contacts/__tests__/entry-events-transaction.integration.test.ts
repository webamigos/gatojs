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
import { deleteEntryCommand } from "../services/commands/delete-entry-command";
import { updateEntryCommand } from "../services/commands/update-entry-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  received,
  recordTraces,
  refuseCommitsOf,
  SAVE_FAILED,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedEntry } from "./entries-fixture";
import { contactsTables } from "./people-fixture";
import {
  jobsInstalled,
  queue,
  queuedJobs,
  queueJobOfEvents,
  refusedJobs,
  refuseJobs,
} from "./queue-fixture";

let world: World;
let companyId: string;
let id: string;

const FIELDS = { kind: "call", text: "Signed", personId: null };

const WRITES: [string, () => Promise<unknown>][] = [
  ["adding an entry", () => addEntryCommand({ ...FIELDS, companyId })],
  [
    "changing an entry",
    () =>
      updateEntryCommand({ ...FIELDS, companyId, id, version: SAVED_VERSION }),
  ],
  [
    "deleting an entry",
    () => deleteEntryCommand({ id, version: SAVED_VERSION }),
  ],
];

beforeAll(() => {
  recordTraces();
  queueJobOfEvents([
    "contacts.entry-added",
    "contacts.entry-updated",
    "contacts.entry-deleted",
  ]);
});

beforeEach(async () => {
  world = await createWorld();
  companyId = await seedCompany(world.orgA, "Northwind");
  id = await seedEntry(world.orgA, { companyId });
  await signInAs(world.olga, world.orgA);
  forgetTraces();
  refuseJobs();
});

afterEach(allowWrites);

afterAll(async () => {
  await prisma.$disconnect();
});

it.each(WRITES)(
  "%s saves nothing when the job of its event cannot be queued",
  async (_name, write) => {
    const before = await contactsTables();

    expect(await write()).toEqual(SAVE_FAILED);

    expect(refusedJobs).toHaveLength(1);
    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  },
);

it.skipIf(!jobsInstalled).each(WRITES)(
  "%s leaves no job and no event when the commit fails after the event",
  async (_name, write) => {
    queue.refuses = false;
    const before = await contactsTables();
    await refuseCommitsOf("contact_entries");

    expect(await write()).toEqual(SAVE_FAILED);

    expect(await queuedJobs()).toEqual([]);
    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);

    await allowWrites();
    expect(await write()).toMatchObject({ success: true });
    expect(await queuedJobs()).toEqual([{ job: "probe.contacts-changed" }]);
    expect(received).toHaveLength(1);
  },
);
