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
import { updateDraftCommand } from "../services/commands/update-draft-command";
import {
  aboveTheLimit,
  change,
  createApprovalWorld,
  expectNothingMoves,
  seedDraft,
  setListPrice,
  storedVersion,
  versionOnPage,
  withinTheLimit,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import {
  ANY_NAME,
  archivePerson,
  BUYER_MISSING,
  PERSON_ERASED,
  removePersonalData,
  seedPrivate,
  seedPrivateSent,
} from "./private-fixture";
import {
  audits,
  forgetQuoteTraces,
  NOW,
  quoteInput,
  received,
  recordQuoteTraces,
  SAVED_AT,
  signInAs,
  storedQuote,
} from "./quotes-fixture";
import { changeQuote } from "./send-fixture";
import { seedNext } from "./versions-fixture";

const CHANGES = [
  ["confirm", withinTheLimit, "approved"],
  ["submit", aboveTheLimit, "pending_approval"],
] as const;

let world: ApprovalWorld;

function seedPrivateDraft(
  content: typeof withinTheLimit,
  personId: string | null = world.own.anna,
  status = "draft",
): Promise<SeededQuote> {
  const { version, items } = content(world);
  return seedPrivate(world.orgA, world.own, "Q/1/2027", {
    quote: { ownerId: world.marek.id, personId },
    version: { ...version, createdById: world.marek.id, status },
    items,
  });
}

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

describe.each(CHANGES)("%s", (transition, content, status) => {
  it("works for a private person, and no event or entry of the log has the name", async () => {
    const quote = await seedPrivateDraft(content);

    expect(await change(quote, transition)).toMatchObject({ success: true });

    expect(await storedVersion(quote.versionId)).toMatchObject({ status });
    expect(received).not.toEqual([]);
    expect(audits).not.toEqual([]);
    expect(JSON.stringify([received, audits])).not.toMatch(ANY_NAME);
  });

  it("works for a private person in the archive", async () => {
    const quote = await seedPrivateDraft(content);
    await archivePerson(world.own.anna);

    expect(await change(quote, transition)).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({ status });
  });

  it("is refused without a customer", async () => {
    const quote = await seedPrivateDraft(content, null);

    await expectNothingMoves(() => change(quote, transition), BUYER_MISSING);
  });

  it("without a customer does not count the amounts again", async () => {
    const quote = await seedPrivateDraft(content, null);
    await setListPrice(world.goods.x, "110");

    await expectNothingMoves(() => change(quote, transition), BUYER_MISSING);
  });

  it("is refused when the data of the private person was removed after sending", async () => {
    const { version, items } = content(world);
    const sent = await seedPrivateSent(world, "Q/1/2027", {
      status: "rejected",
    });
    const quote = await seedNext(world, sent, 2, "draft", version, items);
    await removePersonalData(world.own.anna);
    await setListPrice(world.goods.x, "110");

    await expectNothingMoves(() => change(quote, transition), PERSON_ERASED);
  });

  it("works for a company without a recipient", async () => {
    const quote = await seedDraft(world, content(world));

    expect(await change(quote, transition)).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({ status });
  });

  it("works for a company whose recipient has removed data", async () => {
    const quote = await seedDraft(world, content(world));
    await changeQuote(quote.id, { personId: world.own.anna });
    await removePersonalData(world.own.anna);

    expect(await change(quote, transition)).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({ status });
  });
});

describe("a quote that lost its customer", () => {
  it("is submitted after it was saved with a new one", async () => {
    const quote = await seedPrivateDraft(aboveTheLimit, null);
    expect(await change(quote, "submit")).toEqual(BUYER_MISSING);

    expect(
      await updateDraftCommand({
        ...quoteInput(world.own, {
          companyId: null,
          personId: world.own.ewa,
          items: [
            {
              variantId: world.goods.x,
              quantity: "1",
              discountPercent: "15",
            },
          ],
        }),
        versionId: quote.versionId,
        version: await versionOnPage(quote.versionId),
      }),
    ).toEqual({ success: true });
    expect(await change(quote, "submit")).toMatchObject({ success: true });

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "pending_approval",
      net: "85",
    });
    expect(await storedQuote(quote.id)).toMatchObject({
      companyId: null,
      personId: world.own.ewa,
    });
  });

  it.each([
    ["withdraw", "pending_approval"],
    ["reopen", "approved"],
  ] as const)("goes back to a draft with %s", async (transition, status) => {
    const quote = await seedPrivateDraft(aboveTheLimit, null, status);

    expect(await change(quote, transition)).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
    });
  });

  it("leaves a quote with a customer alone", async () => {
    const lost = await seedPrivateDraft(withinTheLimit, null);
    const other = await seedDraft(world, withinTheLimit(world), {}, "Q/2/2027");

    expect(await change(other, "confirm")).toMatchObject({ success: true });
    expect(await storedVersion(lost.versionId)).toMatchObject({
      status: "draft",
      updatedAt: SAVED_AT,
    });
  });
});
