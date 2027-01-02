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

import { prisma } from "@/shared/lib/prisma";
import {
  aboveTheLimit,
  APPROVAL_NEEDED,
  change,
  createApprovalWorld,
  expectNothingMoves,
  historyOf,
  roundOnPage,
  seedDraft,
  seedPending,
  storedVersion,
  withinTheLimit,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import {
  audits,
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  SAVED_AT,
  sentEvents,
  signInAs,
  storedItems,
} from "./quotes-fixture";

let world: ApprovalWorld;

const at = (time: string) => vi.setSystemTime(new Date(`2027-03-01T${time}Z`));

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function statusEvent(
  { id, versionId }: SeededQuote,
  transition: string,
  from: string,
  to: string,
) {
  return {
    name: "quotes.status-changed",
    payload: {
      workflow: "quotes.version",
      recordId: versionId,
      statusChangeId: expect.any(String),
      transition,
      from,
      to,
      quoteId: id,
      number: "Q/1/2027",
      versionNumber: 1,
    },
  };
}

describe("a draft without a reason for an approval", () => {
  it("is confirmed by its salesperson, with one event, one entry of the log and one of the history", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));

    expect(await change(quote, "confirm")).toMatchObject({
      success: true,
      data: { transition: "confirm", from: "draft", to: "approved" },
    });

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      statusSince: NOW,
      approvalReasons: [],
      net: "90",
      tax: "20.7",
      gross: "110.7",
      submittedById: null,
      submittedAt: null,
    });
    expect(sentEvents()).toEqual([
      statusEvent(quote, "confirm", "draft", "approved"),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        action: "workflow.status_changed",
        entityType: "quotes.version",
        entityId: quote.versionId,
        oldData: { status: "draft" },
        newData: { status: "approved", transition: "confirm" },
      }),
    ]);
    expect(await historyOf(quote.versionId)).toEqual([
      {
        workflow: "quotes.version",
        transition: "confirm",
        fromStatus: "draft",
        toStatus: "approved",
        reason: null,
        actorUserId: world.marek.id,
      },
    ]);
  });

  it("can be confirmed by another person who may write quotes", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await signInAs(world.teresa, world.orgA);

    expect(await change(quote, "confirm")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      createdById: world.marek.id,
    });
  });

  it("keeps its items, and another draft does not move", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    const other = await seedDraft(world, withinTheLimit(world), {}, "Q/2/2027");
    const before = await storedItems(quote.versionId);

    await change(quote, "confirm");

    expect(await storedItems(quote.versionId)).toEqual(before);
    expect(await storedVersion(other.versionId)).toMatchObject({
      status: "draft",
      updatedAt: SAVED_AT,
    });
  });
});

describe("a draft with a reason for an approval", () => {
  it("is not confirmed, and is submitted with the person and the time", async () => {
    const quote = await seedDraft(world, aboveTheLimit(world));

    await expectNothingMoves(() => change(quote, "confirm"), APPROVAL_NEEDED);

    expect(await change(quote, "submit")).toMatchObject({
      success: true,
      data: { transition: "submit", from: "draft", to: "pending_approval" },
    });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "pending_approval",
      approvalReasons: ["discount"],
      submittedById: world.marek.id,
      submittedAt: NOW,
    });
    expect(sentEvents()).toEqual([
      statusEvent(quote, "submit", "draft", "pending_approval"),
    ]);
  });

  it("does not let an owner skip the approval of an own draft", async () => {
    const quote = await seedDraft(world, aboveTheLimit(world));
    await signInAs(world.olga, world.orgA);

    await expectNothingMoves(() => change(quote, "confirm"), APPROVAL_NEEDED);
  });
});

describe("a submitted quote", () => {
  it("is approved by a head of sales who neither made nor submitted it", async () => {
    const quote = await seedPending(world);
    await signInAs(world.hanna, world.orgA);

    expect(
      await change(quote, "approve", { round: await roundOnPage(quote) }),
    ).toMatchObject({
      success: true,
      data: { transition: "approve", from: "pending_approval", to: "approved" },
    });

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      net: "89.99",
      gross: "110.69",
      submittedById: world.marek.id,
      submittedAt: SAVED_AT,
    });
    expect(sentEvents()).toEqual([
      statusEvent(quote, "approve", "pending_approval", "approved"),
    ]);
    expect(audits).toMatchObject([
      {
        actorUserId: world.hanna.id,
        entityId: quote.versionId,
        newData: { status: "approved", transition: "approve" },
      },
    ]);
    expect(await historyOf(quote.versionId)).toMatchObject([
      { transition: "approve", actorUserId: world.hanna.id },
    ]);
  });

  it("is approved also by a person who may not see costs", async () => {
    const quote = await seedPending(world);
    await signInAs(world.arek, world.orgA);

    expect(
      await change(quote, "approve", { round: await roundOnPage(quote) }),
    ).toMatchObject({ success: true });
  });

  it("is returned with a reason, which is in the history and not in the event", async () => {
    const quote = await seedPending(world);
    await signInAs(world.hanna, world.orgA);

    expect(
      await change(quote, "return", { reason: "Lower the discount" }),
    ).toMatchObject({ success: true });

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
    });
    expect(await historyOf(quote.versionId)).toMatchObject([
      {
        transition: "return",
        fromStatus: "pending_approval",
        toStatus: "draft",
        reason: "Lower the discount",
        actorUserId: world.hanna.id,
      },
    ]);
    expect(sentEvents()).toEqual([
      statusEvent(quote, "return", "pending_approval", "draft"),
    ]);
    expect(JSON.stringify(audits)).not.toContain("Lower the discount");
  });

  it.each(["createdById", "submittedById"] as const)(
    "is withdrawn by the person who is only its %s",
    async (field) => {
      const quote = await seedPending(world, {
        createdById: world.teresa.id,
        submittedById: world.teresa.id,
        [field]: world.marek.id,
      });

      expect(await change(quote, "withdraw")).toMatchObject({ success: true });
      expect(await storedVersion(quote.versionId)).toMatchObject({
        status: "draft",
      });
      expect(sentEvents()).toEqual([
        statusEvent(quote, "withdraw", "pending_approval", "draft"),
      ]);
    },
  );
});

describe("an approved quote", () => {
  it("goes back to a draft, and then needs a new approval by another round", async () => {
    const quote = await seedPending(world);
    await signInAs(world.hanna, world.orgA);
    const firstRound = await roundOnPage(quote);
    await change(quote, "approve", { round: firstRound });
    forgetQuoteTraces();

    at("10:01:00");
    await signInAs(world.marek, world.orgA);
    expect(await change(quote, "reopen")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
    });
    expect(sentEvents()).toEqual([
      statusEvent(quote, "reopen", "approved", "draft"),
    ]);

    at("10:02:00");
    await expectNothingMovesAfterForget(quote);
    expect(await change(quote, "submit")).toMatchObject({ success: true });

    at("10:03:00");
    await signInAs(world.hanna, world.orgA);
    const secondRound = await roundOnPage(quote);
    expect(firstRound).toEqual(expect.any(String));
    expect(secondRound).toEqual(expect.any(String));
    expect(secondRound).not.toBe(firstRound);
    expect(
      await change(quote, "approve", { round: secondRound }),
    ).toMatchObject({ success: true });
    expect(
      (await historyOf(quote.versionId)).map(({ transition }) => transition),
    ).toEqual(["approve", "reopen", "submit", "approve"]);
  });

  async function expectNothingMovesAfterForget(quote: SeededQuote) {
    forgetQuoteTraces();
    await expectNothingMoves(() => change(quote, "confirm"), APPROVAL_NEEDED);
  }

  it("is not counted again when the list changes before the approval", async () => {
    const quote = await seedPending(world);
    await prisma.priceListItem.updateMany({
      where: { variantId: world.goods.x, organizationId: world.orgA },
      data: { unitPrice: "110" },
    });
    await signInAs(world.hanna, world.orgA);

    expect(
      await change(quote, "approve", { round: await roundOnPage(quote) }),
    ).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      gross: "110.69",
    });
    expect(await storedItems(quote.versionId)).toMatchObject([
      { unitPrice: "100", listPrice: "100" },
    ]);
  });
});
