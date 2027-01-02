import { existsSync } from "node:fs";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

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

import { moduleJobs, moduleSubscribers } from "@/server-registry.generated";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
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

const jobsInstalled = existsSync(
  path.join(process.cwd(), "src/features/jobs/module.ts"),
);

interface TablesOfJobs {
  jobOutbox: { findMany(args: unknown): Promise<{ job: string }[]> };
}

// WHY: this model exists only with the jobs module; projects without it still type-check.
const { jobOutbox } = prisma as unknown as TablesOfJobs;

const queue = { refuses: true };
const refusedJobs: string[] = [];

function probeOfQueue(event: string) {
  return {
    id: `probe.queue-${event}`,
    queued: {
      job: "probe.entry-changed",
      payload: () => {
        if (queue.refuses) {
          refusedJobs.push(event);
          throw new Error("the queue refuses the job");
        }
        return { event };
      },
    },
  };
}

function queuedJobs() {
  return withoutTenantScope("test: every job in the outbox", () =>
    jobOutbox.findMany({ select: { job: true } }),
  );
}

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
  (moduleSubscribers as unknown as object[]).push({
    module: "probe",
    value: {
      "contacts.entry-added": probeOfQueue("added"),
      "contacts.entry-updated": probeOfQueue("updated"),
      "contacts.entry-deleted": probeOfQueue("deleted"),
    },
  });
  (moduleJobs as unknown as object[]).push({
    module: "probe",
    value: {
      "probe.entry-changed": {
        scope: "organization",
        payload: z.object({ event: z.string() }),
        run: () => undefined,
      },
    },
  });
});

beforeEach(async () => {
  world = await createWorld();
  companyId = await seedCompany(world.orgA, "Northwind");
  id = await seedEntry(world.orgA, { companyId });
  await signInAs(world.olga, world.orgA);
  forgetTraces();
  refusedJobs.length = 0;
  queue.refuses = true;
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
    expect(await queuedJobs()).toEqual([{ job: "probe.entry-changed" }]);
    expect(received).toHaveLength(1);
  },
);
