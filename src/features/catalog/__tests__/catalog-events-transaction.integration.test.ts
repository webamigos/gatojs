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

import { prisma } from "@/shared/lib/prisma";
import { moduleJobs, moduleSubscribers } from "@/server-registry.generated";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { saveTaxRateCommand } from "../services/commands/save-tax-rate-command";
import { saveUnitCommand } from "../services/commands/save-unit-command";
import {
  COMMANDS,
  seedRecords,
  type Records,
} from "./catalog-commands-fixture";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  received,
  recordTraces,
  refuseCommits,
  SAVE_FAILED,
  signInAs,
  storedCatalog,
  type World,
} from "./catalog-fixture";

const EVENTS = [
  "catalog.dictionary-changed",
  "catalog.settings-changed",
  "catalog.product-created",
  "catalog.product-updated",
  "catalog.product-archived",
  "catalog.product-restored",
  "catalog.variant-archived",
  "catalog.variant-restored",
  "catalog.price-list-saved",
  "catalog.price-list-archived",
  "catalog.price-list-restored",
  "catalog.prices-changed",
  "catalog.costs-changed",
];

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
      job: "probe.catalog-changed",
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

const EVERY_WRITE: typeof COMMANDS = [
  ...COMMANDS,
  [
    "saveUnit with an id",
    saveUnitCommand,
    (_world, { unit }) => ({ id: unit, name: "hour", quantityDigits: 2 }),
  ],
  [
    "saveTaxRate with an id",
    saveTaxRateCommand,
    (_world, { taxRate }) => ({ id: taxRate, name: "Lower" }),
  ],
];

let world: World;
let own: Records;

beforeAll(() => {
  recordTraces();
  (moduleSubscribers as unknown as object[]).push({
    module: "probe",
    value: Object.fromEntries(
      EVENTS.map((event) => [event, probeOfQueue(event)]),
    ),
  });
  (moduleJobs as unknown as object[]).push({
    module: "probe",
    value: {
      "probe.catalog-changed": {
        scope: "organization",
        payload: z.object({ event: z.string() }),
        run: () => undefined,
      },
    },
  });
});

beforeEach(async () => {
  world = await createWorld();
  own = await seedRecords(world.orgA, world.inA);
  await signInAs(world.olga, world.orgA);
  forgetTraces();
  refusedJobs.length = 0;
  queue.refuses = true;
});

afterEach(allowWrites);

afterAll(async () => {
  await prisma.$disconnect();
});

it.each(EVERY_WRITE)(
  "%s saves nothing when the job of its event cannot be queued",
  async (_name, command, input) => {
    const before = await storedCatalog();

    expect(await command(input(world, own))).toEqual(SAVE_FAILED);

    expect(refusedJobs).toHaveLength(1);
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  },
);

it.skipIf(!jobsInstalled).each(EVERY_WRITE)(
  "%s leaves no job and no event when the commit fails after the event",
  async (_name, command, input) => {
    queue.refuses = false;
    const before = await storedCatalog();
    await refuseCommits();

    expect(await command(input(world, own))).toEqual(SAVE_FAILED);

    expect(await queuedJobs()).toEqual([]);
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);

    await allowWrites();
    expect(await command(input(world, own))).toMatchObject({ success: true });
    expect(await queuedJobs()).toEqual([{ job: "probe.catalog-changed" }]);
    expect(received).toHaveLength(1);
  },
);
