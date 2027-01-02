import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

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
import { moduleSubscribers } from "@/server-registry.generated";
import { saveTaxRateCommand } from "../services/commands/save-tax-rate-command";
import { saveUnitCommand } from "../services/commands/save-unit-command";
import {
  COMMANDS,
  seedRecords,
  type Records,
} from "./catalog-commands-fixture";
import {
  audits,
  createWorld,
  forgetTraces,
  received,
  recordTraces,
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
];

const refusedJobs: string[] = [];

function queueThatRefuses(event: string) {
  return {
    id: `probe.refuse-${event}`,
    queued: {
      job: "probe.refused",
      payload: () => {
        refusedJobs.push(event);
        throw new Error("the queue refuses the job");
      },
    },
  };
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
      EVENTS.map((event) => [event, queueThatRefuses(event)]),
    ),
  });
});

beforeEach(async () => {
  world = await createWorld();
  own = await seedRecords(world.orgA, world.inA);
  await signInAs(world.olga, world.orgA);
  forgetTraces();
  refusedJobs.length = 0;
});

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
