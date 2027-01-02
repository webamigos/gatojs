import {
  afterAll,
  afterEach,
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

import {
  backendPid,
  firstPidBlockedBy,
  interleaveWhileHolding,
  type Tx,
} from "@/features/users/__tests__/lock-interleave-fixture";
import { prisma } from "@/shared/lib/prisma";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import {
  change,
  createApprovalWorld,
  historyOf,
  seedDraft,
  storedVersion,
  withinTheLimit,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import {
  NOT_A_DRAFT,
  NOW,
  quoteInput,
  RECORD_CHANGED,
  SAVED_VERSION,
  signInAs,
  storedItems,
} from "./quotes-fixture";

let world: ApprovalWorld;
let quote: SeededQuote;

// WHY: a held row can be read and not written, so the first request stops in the middle of its
// work and the second one starts before the first one is saved.
const holdVersion = (tx: Tx) => tx.$queryRaw`
  SELECT id FROM quote_versions WHERE id = ${quote.versionId}::uuid FOR UPDATE`;

const saveHalfPrice = () =>
  updateDraftCommand({
    ...quoteInput(world.own, {
      items: [
        { variantId: world.goods.x, quantity: "1", discountPercent: "50" },
      ],
    }),
    versionId: quote.versionId,
    version: SAVED_VERSION,
  });

const confirm = () => change(quote, "confirm", { version: SAVED_VERSION });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  quote = await seedDraft(world, withinTheLimit(world));
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saving and confirming one draft at the same moment", () => {
  it("does not approve the discount that was saved first", async () => {
    const [saved, confirmed] = await interleaveWhileHolding(
      holdVersion,
      saveHalfPrice,
      confirm,
    );

    expect(saved).toEqual({ success: true });
    expect(confirmed).toEqual(RECORD_CHANGED);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
      net: "50",
      approvalReasons: ["discount", "margin"],
    });
    expect(await historyOf(quote.versionId)).toEqual([]);
  });

  it("does not save a draft that was confirmed first", async () => {
    const [confirmed, saved] = await interleaveWhileHolding(
      holdVersion,
      confirm,
      saveHalfPrice,
    );

    expect(confirmed).toMatchObject({ success: true });
    expect(saved).toEqual(NOT_A_DRAFT);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      net: "90",
      approvalReasons: [],
    });
    expect(await storedItems(quote.versionId)).toMatchObject([
      { discountPercent: "10", net: "90" },
    ]);
  });

  it("does not hold another quote", async () => {
    const other = await seedDraft(world, withinTheLimit(world), {}, "Q/2/2027");
    const running: ReturnType<typeof saveHalfPrice>[] = [];

    try {
      await prisma.$transaction(
        async (tx) => {
          await holdVersion(tx);
          running.push(saveHalfPrice());
          await firstPidBlockedBy(await backendPid(tx));

          expect(await change(other, "confirm")).toMatchObject({
            success: true,
          });
        },
        { timeout: 10_000 },
      );
    } finally {
      await Promise.allSettled(running);
    }
    expect(await Promise.all(running)).toEqual([{ success: true }]);
  });
});
