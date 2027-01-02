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

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
  },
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
import { archiveQuoteCommand } from "../services/commands/archive-quote-command";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { createVersionCommand } from "../services/commands/create-version-command";
import { restoreQuoteCommand } from "../services/commands/restore-quote-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import {
  change,
  createApprovalWorld,
  seedDraft,
  storedEverything,
  withinTheLimit,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import {
  allowQuoteWrites,
  audits,
  forgetQuoteTraces,
  NOW,
  quoteInput,
  received,
  recordQuoteTraces,
  refuseQuoteCommits,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedQuote,
  signInAs,
} from "./quotes-fixture";
import { seedSent } from "./send-fixture";

const EVENTS = [
  "quotes.created",
  "quotes.version-created",
  "quotes.draft-updated",
  "quotes.status-changed",
  "quotes.archived",
  "quotes.restored",
  "quotes.settings-changed",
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
      job: "probe.quotes-changed",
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

let world: ApprovalWorld;
let draft: SeededQuote;
let archived: SeededQuote;
let sent: SeededQuote;

const WRITES: [
  event: string,
  write: () => Promise<{ success: boolean; code?: string }>,
][] = [
  ["quotes.created", () => createQuoteCommand(quoteInput(world.own))],
  [
    "quotes.version-created",
    () => createVersionCommand({ versionId: sent.versionId }),
  ],
  [
    "quotes.draft-updated",
    () =>
      updateDraftCommand({
        ...quoteInput(world.own),
        versionId: draft.versionId,
        version: SAVED_VERSION,
      }),
  ],
  ["quotes.status-changed", () => change(draft, "confirm")],
  ["quotes.archived", () => archiveQuoteCommand({ recordId: draft.id })],
  ["quotes.restored", () => restoreQuoteCommand({ recordId: archived.id })],
  [
    "quotes.settings-changed",
    () =>
      updateSettingsCommand({
        version: SAVED_VERSION,
        approvalsOn: false,
        maxDiscountPercent: "10",
        validForDays: 30,
        linkDaysAfterEnd: 90,
        consentText: {},
      }),
  ],
];

beforeAll(() => {
  recordQuoteTraces();
  (moduleSubscribers as unknown as object[]).push({
    module: "probe",
    value: Object.fromEntries(
      EVENTS.map((event) => [event, probeOfQueue(event)]),
    ),
  });
  (moduleJobs as unknown as object[]).push({
    module: "probe",
    value: {
      "probe.quotes-changed": {
        scope: "organization",
        payload: z.object({ event: z.string() }),
        run: () => undefined,
      },
    },
  });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  draft = await seedDraft(world, withinTheLimit(world), {}, "Q/8/2027");
  archived = await seedQuote(world.orgA, world.own, "Q/9/2027", {
    quote: { archivedAt: SAVED_AT },
  });
  sent = await seedSent(world, {}, "Q/7/2027");
  await signInAs(world.olga, world.orgA);
  forgetQuoteTraces();
  refusedJobs.length = 0;
  queue.refuses = true;
});

afterEach(async () => {
  vi.useRealTimers();
  await allowQuoteWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

it.each(WRITES)(
  "%s: nothing is saved when the job of the event cannot be queued",
  async (event, write) => {
    const before = await storedEverything();

    expect(await write()).toEqual(SAVE_FAILED);

    expect(refusedJobs).toEqual([event]);
    expect(await storedEverything()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  },
);

it.skipIf(!jobsInstalled).each(WRITES)(
  "%s: no job and no event stays when the commit fails after the event",
  async (event, write) => {
    queue.refuses = false;
    const before = await storedEverything();
    await refuseQuoteCommits();

    expect(await write()).toEqual(SAVE_FAILED);

    expect(await queuedJobs()).toEqual([]);
    expect(await storedEverything()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);

    await allowQuoteWrites();
    expect(await write()).toMatchObject({ success: true });
    expect(await queuedJobs()).toEqual([{ job: "probe.quotes-changed" }]);
    expect(received.map(({ name }) => name)).toEqual([event]);
  },
);
