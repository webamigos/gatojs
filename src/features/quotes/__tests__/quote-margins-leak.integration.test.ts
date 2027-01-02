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

import type { ReactNode } from "react";
import {
  secretsIn,
  wholeText,
} from "@/features/catalog/__tests__/costs-fixture";
import QuotePage from "@/app/[locale]/(app)/quotes/[id]/page";
import { getStatusHistoryQuery } from "@/features/workflows/server";
import { prisma } from "@/shared/lib/prisma";
import { quoteWorkflow } from "../quote-workflow";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { getMarginsQuery } from "../services/queries/get-margins-query";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import { previewTotalsQuery } from "../services/queries/preview-totals-query";
import {
  change,
  createApprovalWorld,
  roundOnPage,
  savedItem,
  seedDraft,
  storedVersion,
  versionOnPage,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import {
  audits,
  forgetQuoteTraces,
  NOW,
  quoteInput,
  received,
  recordQuoteTraces,
  signInAs,
  storedVersions,
} from "./quotes-fixture";

let world: ApprovalWorld;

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

const MARGINS = /(?<![\d.])18[.,]5[34]|1[\s,.]?668[.,]5/g;

function numbersIn(value: unknown): string[] {
  const text = wholeText(value);
  return [...secretsIn(text), ...(text.match(MARGINS) ?? [])];
}

function costlyInput() {
  return quoteInput(world.own, {
    items: [
      { variantId: world.goods.costly, quantity: "1", discountPercent: "0" },
    ],
  });
}

function seedCostly(): Promise<SeededQuote> {
  return seedDraft(world, {
    version: {
      net: "9000",
      tax: "2070",
      gross: "11070",
      approvalReasons: ["margin"],
    },
    items: [
      savedItem(world, world.goods.costly, {
        listPrice: "9000",
        unitPrice: "9000",
        net: "9000",
      }),
    ],
  });
}

function pageOf({ id }: SeededQuote): Promise<ReactNode> {
  return QuotePage({
    params: Promise.resolve({ locale: "en", id }),
    searchParams: Promise.resolve({}),
  });
}

describe("the search for a cost or a margin", () => {
  it.each([
    [{ cost: "7331.4242" }, "7331.42"],
    ["Margin: 18.54%", "18.54"],
    ["Marża: 18,54%", "18,54"],
    [{ minMarginPercent: "37.91" }, "37.91"],
    ["PLN 1,668.58", "1,668.5"],
  ])("finds it in %o", (value, found) => {
    expect(numbersIn(value)).toEqual([found]);
  });

  it("finds all of it on the page and in the query of a head of sales", async () => {
    const quote = await seedCostly();
    await signInAs(world.hanna, world.orgA);

    for (const answer of [
      await getMarginsQuery(quote.id),
      await pageOf(quote),
    ]) {
      expect(numbersIn(answer)).toEqual(
        expect.arrayContaining(["7331.42", "37.91", "18.54"]),
      );
    }
  });
});

describe("people who may not see costs", () => {
  it.each(["marek", "arek"] as const)(
    "get the reason and no number in any answer: %s",
    async (name) => {
      const quote = await seedCostly();
      await signInAs(world[name], world.orgA);
      const { companyId, currency, items } = costlyInput();

      const page = await pageOf(quote);
      const details = await getQuoteQuery(quote.id);

      expect(details?.current.approvalReasons).toEqual(["margin"]);
      expect(wholeText(page)).toContain("Saved item");
      expect(
        numbersIn([
          page,
          details,
          await getStatusChangesQuery(quote.id),
          await listQuotesQuery({}),
          await previewTotalsQuery({ companyId, currency, items }),
          await getMarginsQuery(quote.id).catch((error: unknown) => error),
        ]),
      ).toEqual([]);
    },
  );

  it("get no number from a command, and the events, the log and the history have none", async () => {
    const created = await createQuoteCommand(costlyInput());
    const id = created.data?.id ?? "";
    const [version] = await storedVersions(id);
    const quote = { id, versionId: version?.id ?? "" };
    const answers: unknown[] = [
      created,
      await updateDraftCommand({
        ...costlyInput(),
        versionId: quote.versionId,
        version: await versionOnPage(quote.versionId),
      }),
      await change(quote, "confirm"),
      await change(quote, "submit"),
      await change(quote, "withdraw"),
      await change(quote, "submit"),
    ];
    await signInAs(world.arek, world.orgA);
    answers.push(
      await change(quote, "approve", { round: await roundOnPage(quote) }),
      await change(quote, "reopen"),
      await getStatusHistoryQuery(quoteWorkflow, quote.versionId),
    );

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
      approvalReasons: ["margin"],
    });
    expect(received).toHaveLength(7);
    expect(audits).toHaveLength(7);
    expect(numbersIn([answers, received, audits])).toEqual([]);
  });
});
