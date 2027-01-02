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
  async () => (await import("./next-fixture")).routingWithLinks,
);

const { queue, refusedJobs } = vi.hoisted(() => ({
  queue: { refuses: "" },
  refusedJobs: [] as string[],
}));

vi.mock("@/shared/lib/jobs/enqueue-job", () => ({
  enqueueJob: async (_origin: unknown, job: string) => {
    if (job === `probe.${queue.refuses}`) {
      refusedJobs.push(queue.refuses);
      throw new Error("the queue refuses the job");
    }
  },
}));

import { moduleSubscribers } from "@/server-registry.generated";
import { prisma } from "@/shared/lib/prisma";
import {
  accept,
  ANSWER_NOT_SAVED,
  record,
  recordRejection,
  reject,
  savedOn,
  seedShared,
} from "./answer-fixture";
import {
  createApprovalWorld,
  expectNothingMoves,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  signInAs,
} from "./quotes-fixture";

function queued(event: string) {
  return {
    id: `probe.queue-${event}`,
    queued: { job: `probe.${event}`, payload: () => ({}) },
  };
}

let world: ApprovalWorld;

beforeAll(() => {
  recordQuoteTraces();
  (moduleSubscribers as unknown as object[]).push({
    module: "probe",
    value: {
      "quotes.status-changed": queued("quotes.status-changed"),
      "quotes.accepted": queued("quotes.accepted"),
      "quotes.rejected": queued("quotes.rejected"),
    },
  });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
  refusedJobs.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an answer whose event cannot be queued", () => {
  it.each([
    ["an acceptance", accept, "quotes.status-changed"],
    ["an acceptance", accept, "quotes.accepted"],
    ["a rejection", reject, "quotes.status-changed"],
    ["a rejection", reject, "quotes.rejected"],
    ["a recorded acceptance", record, "quotes.status-changed"],
    ["a recorded acceptance", record, "quotes.accepted"],
    ["a recorded rejection", recordRejection, "quotes.status-changed"],
    ["a recorded rejection", recordRejection, "quotes.rejected"],
  ])("is not saved: %s", async (_name, answer, event) => {
    queue.refuses = event;
    const quote = await seedShared(world);

    await expectNothingMoves(() => answer(quote), ANSWER_NOT_SAVED);
    expect(refusedJobs).toEqual([event]);

    queue.refuses = "";
    expect(await answer(quote)).toEqual(savedOn("2027-03-01"));
  });
});
