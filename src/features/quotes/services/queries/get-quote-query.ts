import "server-only";

import { companyScope, personScope } from "@/features/contacts/api";
import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { dateColumnToDay } from "@/shared/lib/timezone";
import { approvalReasonSchema } from "../../contracts/approval-reason";
import { statusSchema } from "../../contracts/quote-status";
import type {
  QuoteDetails,
  QuoteVersionDetails,
} from "../../contracts/quote.types";
import { namedTotals } from "../named-rates";
import { quoteScope } from "../quote-scope";

const SEES_PARTIES = "a person who sees a quote also sees for whom it is";

const ITEM = {
  id: true,
  variantId: true,
  code: true,
  name: true,
  description: true,
  unitName: true,
  quantityDigits: true,
  quantity: true,
  listPrice: true,
  priceListName: true,
  unitPrice: true,
  discountPercent: true,
  net: true,
  taxRateId: true,
  taxRateName: true,
  taxPercent: true,
} as const satisfies Prisma.QuoteItemSelect;

function versionSelect(organizationId: string) {
  return {
    id: true,
    versionNumber: true,
    updatedAt: true,
    status: true,
    validUntil: true,
    introduction: true,
    terms: true,
    internalNote: true,
    approvalReasons: true,
    net: true,
    tax: true,
    gross: true,
    items: {
      where: { organizationId },
      orderBy: { position: "asc" },
      select: ITEM,
    },
  } as const satisfies Prisma.QuoteVersionSelect;
}

type VersionRow = Prisma.QuoteVersionGetPayload<{
  select: ReturnType<typeof versionSelect>;
}>;

function toVersion(
  {
    updatedAt,
    status,
    validUntil,
    net,
    tax,
    gross,
    items,
    approvalReasons,
    ...rest
  }: VersionRow,
  currency: string,
): QuoteVersionDetails {
  const shown = items.map((item) => ({
    ...item,
    quantity: item.quantity.toFixed(),
    listPrice: item.listPrice?.toFixed() ?? null,
    unitPrice: item.unitPrice.toFixed(),
    discountPercent: item.discountPercent.toFixed(),
    net: item.net.toFixed(),
    taxPercent: item.taxPercent.toFixed(),
  }));
  return {
    ...rest,
    version: recordVersion(updatedAt),
    status: statusSchema.parse(status),
    approvalReasons: approvalReasons.map((reason) =>
      approvalReasonSchema.parse(reason),
    ),
    validUntil: dateColumnToDay(validUntil),
    net: net.toFixed(),
    tax: tax.toFixed(),
    gross: gross.toFixed(),
    items: shown.map(({ taxPercent: _taxPercent, ...item }) => item),
    rates: namedTotals(shown, currency).rates,
  };
}

function nameOfPerson({
  firstName,
  lastName,
}: {
  firstName: string | null;
  lastName: string | null;
}): string {
  return [firstName, lastName].filter(Boolean).join(" ");
}

export async function getQuoteQuery(id: string): Promise<QuoteDetails | null> {
  const context = await requirePermission("quotes.view");
  if (!isId(id)) {
    return null;
  }
  const { organizationId } = context;
  const quote = await prisma.quote.findFirst({
    where: quoteScope.where(context, {
      id,
      organizationId,
      archivedAt: anyArchiveState,
    }),
    select: {
      id: true,
      number: true,
      currency: true,
      archivedAt: true,
      company: {
        select: {
          ...companyScope.every(SEES_PARTIES),
          id: true,
          name: true,
          archivedAt: true,
        },
      },
      person: {
        select: {
          ...personScope.every(SEES_PARTIES),
          id: true,
          firstName: true,
          lastName: true,
        },
      },
      owner: { select: { id: true, name: true } },
      currentVersion: { select: versionSelect(organizationId) },
      _count: {
        select: {
          versions: { where: { organizationId, sentAt: { not: null } } },
        },
      },
    },
  });
  if (quote === null || quote.currentVersion === null) {
    return null;
  }
  const { company, person, currentVersion, _count, ...rest } = quote;
  return {
    ...rest,
    company: {
      id: company.id,
      name: company.name,
      isArchived: company.archivedAt !== null,
    },
    person: person && { id: person.id, name: nameOfPerson(person) },
    wasSent: _count.versions > 0,
    current: toVersion(currentVersion, quote.currency),
  };
}
