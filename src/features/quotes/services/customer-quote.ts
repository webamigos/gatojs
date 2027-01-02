import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { appTimezone } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  calendarDayInTimeZone,
  dateColumnToDay,
  resolveTimezone,
} from "@/shared/lib/timezone";
import { buyerSchema, type Buyer } from "../contracts/buyer.schemas";
import type {
  CustomerItem,
  CustomerQuote,
  CustomerRate,
  ShownQuote,
} from "../contracts/customer-quote.types";
import { statusSchema, type QuoteStatus } from "../contracts/quote-status";
import { namedTotals } from "./named-rates";
import { quoteScope } from "./quote-scope";
import { grossOfItem } from "./quote-totals";
import { isAfterLastDay } from "./send-version";

const ITEM = {
  code: true,
  name: true,
  description: true,
  quantity: true,
  unitName: true,
  unitPrice: true,
  discountPercent: true,
  net: true,
  taxRateId: true,
  taxRateName: true,
  taxPercent: true,
} as const satisfies Prisma.QuoteItemSelect;

type ItemRow = Prisma.QuoteItemGetPayload<{ select: typeof ITEM }>;

function shownState(
  status: QuoteStatus,
  isLate: boolean,
): CustomerQuote["state"] | null {
  switch (status) {
    case "sent":
      return isLate ? "expired" : "open";
    case "accepted":
    case "rejected":
    case "expired":
      return status;
    case "superseded":
      return "outdated";
    default:
      return null;
  }
}

function toItem(
  item: ItemRow,
  { buyer, currency }: { buyer: Buyer; currency: string },
): CustomerItem {
  const net = item.net.toFixed();
  return {
    code: item.code,
    name: item.name,
    description: item.description,
    quantity: item.quantity.toFixed(),
    unitName: item.unitName,
    unitPrice: item.unitPrice.toFixed(),
    discountPercent: item.discountPercent.toFixed(),
    net,
    gross:
      buyer.kind === "person"
        ? grossOfItem({ net, taxPercent: item.taxPercent.toFixed() }, currency)
        : null,
    taxRateName: item.taxRateName,
  };
}

function toRates(items: readonly ItemRow[], currency: string): CustomerRate[] {
  const { rates } = namedTotals(
    items.map(
      ({ quantity, unitPrice, discountPercent, taxPercent, ...rest }) => ({
        ...rest,
        quantity: quantity.toFixed(),
        unitPrice: unitPrice.toFixed(),
        discountPercent: discountPercent.toFixed(),
        taxPercent: taxPercent.toFixed(),
      }),
    ),
    currency,
  );
  return rates.map(({ taxRateName, net, tax }) => ({ taxRateName, net, tax }));
}

// WHY: every field is named one by one. A new column of a quote must not reach the customer by
// itself.
export async function customerQuote({
  organizationId,
  versionId,
}: {
  organizationId: string;
  versionId: string;
}): Promise<CustomerQuote | null> {
  const row = await prisma.quoteVersion.findFirst({
    where: {
      id: versionId,
      organizationId,
      quote: {
        ...quoteScope.every("the link of a version shows this version"),
        organizationId,
        archivedAt: anyArchiveState,
      },
    },
    select: {
      status: true,
      versionNumber: true,
      validUntil: true,
      sentAt: true,
      buyer: true,
      introduction: true,
      terms: true,
      net: true,
      tax: true,
      gross: true,
      organization: { select: { name: true, timezone: true } },
      quote: {
        select: {
          ...quoteScope.every("the link of a version shows this version"),
          number: true,
          currency: true,
        },
      },
      answer: { select: { answeredAt: true } },
      items: {
        where: { organizationId },
        orderBy: { position: "asc" },
        select: ITEM,
      },
    },
  });
  if (row === null) {
    return null;
  }
  const { organization, quote, answer, items, sentAt } = row;
  const timezone = resolveTimezone(organization.timezone, appTimezone());
  const state = shownState(
    statusSchema.parse(row.status),
    isAfterLastDay(row.validUntil, timezone),
  );
  if (state === null || state === "outdated") {
    return state && { state };
  }
  const dayOf = (date: Date | undefined | null): string | null =>
    date ? calendarDayInTimeZone(date, timezone) : null;
  const { currency } = quote;
  const buyer = buyerSchema.parse(row.buyer);
  const shown: ShownQuote = {
    state,
    organizationName: organization.name,
    number: quote.number,
    versionNumber: row.versionNumber,
    sentOn: dayOf(sentAt),
    validUntil: dateColumnToDay(row.validUntil),
    answeredOn: dayOf(answer?.answeredAt),
    buyer,
    introduction: row.introduction,
    terms: row.terms,
    currency,
    items: items.map((item) => toItem(item, { buyer, currency })),
    rates: toRates(items, currency),
    net: row.net.toFixed(),
    tax: row.tax.toFixed(),
    gross: row.gross.toFixed(),
  };
  return shown;
}
