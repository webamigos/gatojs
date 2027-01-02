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
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { moduleSubscribers } from "@/server-registry.generated";
import { prisma } from "@/shared/lib/prisma";
import {
  aboveTheLimit,
  change,
  createApprovalWorld,
  expectNothingMoves,
  roundOnPage,
  seedDraft,
  seedPending,
  withinTheLimit,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  SAVE_FAILED,
  signInAs,
} from "./quotes-fixture";

const refusedJobs: string[] = [];

const queueThatRefuses = {
  id: "probe.refuse-status-changed",
  queued: {
    job: "probe.refused",
    payload: () => {
      refusedJobs.push("quotes.status-changed");
      throw new Error("the queue refuses the job");
    },
  },
};

let world: ApprovalWorld;

beforeAll(() => {
  recordQuoteTraces();
  (moduleSubscribers as unknown as object[]).push({
    module: "probe",
    value: { "quotes.status-changed": queueThatRefuses },
  });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  forgetQuoteTraces();
  refusedJobs.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a change of a status whose event cannot be queued", () => {
  it.each(["confirm", "submit", "withdraw", "reopen"] as const)(
    "%s moves nothing",
    async (transition) => {
      const quote = await {
        confirm: () => seedDraft(world, withinTheLimit(world)),
        submit: () => seedDraft(world, aboveTheLimit(world)),
        withdraw: () => seedPending(world),
        reopen: () =>
          seedDraft(world, withinTheLimit(world), { status: "approved" }),
      }[transition]();
      await signInAs(world.marek, world.orgA);

      await expectNothingMoves(() => change(quote, transition), SAVE_FAILED);
      expect(refusedJobs).toHaveLength(1);
    },
  );

  it.each(["approve", "return"] as const)(
    "%s moves nothing",
    async (transition) => {
      const quote = await seedPending(world);
      await signInAs(world.hanna, world.orgA);
      const fields =
        transition === "approve"
          ? { round: await roundOnPage(quote) }
          : { reason: "No" };

      await expectNothingMoves(
        () => change(quote, transition, fields),
        SAVE_FAILED,
      );
      expect(refusedJobs).toHaveLength(1);
    },
  );
});
