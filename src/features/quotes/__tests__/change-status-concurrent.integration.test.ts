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
  change,
  createApprovalWorld,
  historyOf,
  PRICES_CHANGED,
  roundOnPage,
  seedDraft,
  seedPending,
  setListPrice,
  STATUS_CHANGED,
  storedVersion,
  versionOnPage,
  withinTheLimit,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import {
  audits,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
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

type Answer = Awaited<ReturnType<typeof change>>;

const LATE = ["workflows.status-changed", "core.record-changed"];

async function expectOneChange(
  { versionId }: SeededQuote,
  answers: Answer[],
): Promise<void> {
  const refusals = answers.filter(({ success }) => !success);
  expect(refusals).toHaveLength(answers.length - 1);
  for (const { code } of refusals) {
    expect(LATE).toContain(code);
  }
  expect(await historyOf(versionId)).toHaveLength(1);
  expect(received).toHaveLength(1);
  expect(audits).toHaveLength(1);
}

describe("clicks at the same moment", () => {
  it("confirm a draft once", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));

    const answers = await Promise.all([
      change(quote, "confirm"),
      change(quote, "confirm"),
      change(quote, "confirm"),
    ]);

    await expectOneChange(quote, answers);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
    });
  });

  it("submit a draft once", async () => {
    const quote = await seedDraft(world, aboveTheLimit(world));

    await expectOneChange(
      quote,
      await Promise.all([change(quote, "submit"), change(quote, "submit")]),
    );
  });

  it("approve a quote once", async () => {
    const quote = await seedPending(world);
    await signInAs(world.hanna, world.orgA);
    const round = await roundOnPage(quote);

    await expectOneChange(
      quote,
      await Promise.all([
        change(quote, "approve", { round }),
        change(quote, "approve", { round }),
      ]),
    );
  });

  it("save the new price of a draft once, and confirm nothing", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await setListPrice(world.goods.x, "110");
    const version = await versionOnPage(quote.versionId);

    const answers = await Promise.all([
      change(quote, "confirm", { version }),
      change(quote, "confirm", { version }),
    ]);

    expect(answers.filter(({ success }) => success)).toEqual([]);
    expect(answers).toContainEqual(PRICES_CHANGED);
    expect(await storedItems(quote.versionId)).toMatchObject([
      { unitPrice: "110", net: "99" },
    ]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
    });
  });
});

describe("the second of two people who had the same page", () => {
  it("does not approve again", async () => {
    const quote = await seedPending(world);
    const version = await versionOnPage(quote.versionId);
    await signInAs(world.arek, world.orgA);
    const round = await roundOnPage(quote);
    await signInAs(world.hanna, world.orgA);
    const first = await change(quote, "approve", { round, version });
    expect(first).toMatchObject({ success: true });

    at("10:00:01");
    await signInAs(world.arek, world.orgA);

    expect(await change(quote, "approve", { round, version })).toEqual(
      STATUS_CHANGED,
    );
    expect(await historyOf(quote.versionId)).toMatchObject([
      { transition: "approve", actorUserId: world.hanna.id },
    ]);
  });

  it("does not return a quote that was approved", async () => {
    const quote = await seedPending(world);
    const version = await versionOnPage(quote.versionId);
    await signInAs(world.hanna, world.orgA);
    await change(quote, "approve", {
      round: await roundOnPage(quote),
      version,
    });
    at("10:00:01");
    await signInAs(world.arek, world.orgA);

    const late = await change(quote, "return", { reason: "No", version });

    expect(late.success).toBe(false);
    expect(LATE).toContain(late.code);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
    });
  });
});
