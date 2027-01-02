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
import { closeLinksCommand } from "../services/commands/close-links-command";
import { createLinkCommand } from "../services/commands/create-link-command";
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
import {
  NEW_ADDRESS,
  seedApproved,
  seedLinkTo,
  seedSent,
  send,
} from "./send-fixture";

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
      "quotes.sent": queued("quotes.sent"),
      "share-links.created": queued("share-links.created"),
      "share-links.revoked": queued("share-links.revoked"),
    },
  });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  forgetQuoteTraces();
  refusedJobs.length = 0;
  queue.refuses = "quotes.status-changed";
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

describe("a quote sent while an event cannot be queued", () => {
  it.each(["quotes.status-changed", "quotes.sent", "share-links.created"])(
    "stays approved and gets no link: %s",
    async (event) => {
      queue.refuses = event;
      const quote = await seedApproved(world);
      await signInAs(world.marek, world.orgA);

      await expectNothingMoves(() => send(quote), SAVE_FAILED);
      expect(refusedJobs).toEqual([event]);

      queue.refuses = "";
      expect(await send(quote)).toEqual(NEW_ADDRESS);
    },
  );
});

describe("links of a sent quote while an event cannot be queued", () => {
  it("are not made", async () => {
    queue.refuses = "share-links.created";
    const { versionId } = await seedSent(world);
    await signInAs(world.marek, world.orgA);

    await expectNothingMoves(
      () => createLinkCommand({ versionId }),
      SAVE_FAILED,
    );
    expect(refusedJobs).toEqual(["share-links.created"]);
  });

  it("are not closed, none of them", async () => {
    queue.refuses = "share-links.revoked";
    const { versionId } = await seedSent(world);
    await seedLinkTo(world.orgA, versionId);
    await seedLinkTo(world.orgA, versionId);
    await signInAs(world.marek, world.orgA);

    await expectNothingMoves(
      () => closeLinksCommand({ versionId }),
      SAVE_FAILED,
    );
    expect(refusedJobs[0]).toBe("share-links.revoked");
  });
});
