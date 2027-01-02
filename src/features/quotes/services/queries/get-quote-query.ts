import "server-only";

import { productFactsFor } from "@/features/catalog/api";
import { companyScope, personScope } from "@/features/contacts/api";
import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { dateColumnToDay } from "@/shared/lib/timezone";
import { approvalReasonSchema } from "../../contracts/approval-reason";
import { buyerSchema } from "../../contracts/buyer.schemas";
import { newVersionRefusal } from "../../contracts/new-version";
import { statusSchema } from "../../contracts/quote-status";
import type {
  QuoteDetails,
  QuoteVersionDetails,
} from "../../contracts/quote.types";
import { itemsBefore } from "../items-before";
import { namedTotals } from "../named-rates";
import type { QuoteContext } from "../quote-client";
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
    buyer: true,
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

function toItems(rows: VersionRow["items"]) {
  return rows.map((item) => ({
    ...item,
    quantity: item.quantity.toFixed(),
    listPrice: item.listPrice?.toFixed() ?? null,
    unitPrice: item.unitPrice.toFixed(),
    discountPercent: item.discountPercent.toFixed(),
    net: item.net.toFixed(),
    taxPercent: item.taxPercent.toFixed(),
  }));
}

function personInCopy(buyer: VersionRow["buyer"]): string | null {
  return buyer === null
    ? null
    : (buyerSchema.parse(buyer).person?.name ?? null);
}

// WHY: what was sent never changes, so only a draft asks the catalog of today.
async function missingProducts(
  context: QuoteContext,
  { status, items }: VersionRow,
): Promise<ReadonlySet<string>> {
  const ids = items.flatMap(({ variantId }) => variantId ?? []);
  if (status !== "draft" || ids.length === 0) {
    return new Set();
  }
  const facts = await productFactsFor(prisma, context, ids);
  return new Set(ids.filter((id) => !facts.has(id)));
}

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
    buyer,
    ...rest
  }: VersionRow,
  currency: string,
  {
    earlier,
    missing,
    hasPerson,
  }: {
    earlier: VersionRow | undefined;
    missing: ReadonlySet<string>;
    hasPerson: boolean;
  },
): QuoteVersionDetails {
  const shown = toItems(items);
  const before = itemsBefore(
    shown,
    earlier
      ? {
          versionNumber: earlier.versionNumber,
          items: toItems(earlier.items),
        }
      : null,
  );
  const isSent = buyer !== null;
  return {
    ...rest,
    version: recordVersion(updatedAt),
    status: statusSchema.parse(status),
    approvalReasons: approvalReasons.map((reason) =>
      approvalReasonSchema.parse(reason),
    ),
    isSent,
    sentTo: personInCopy(buyer),
    hasLostPerson:
      !isSent &&
      !hasPerson &&
      earlier !== undefined &&
      personInCopy(earlier.buyer) !== null,
    validUntil: dateColumnToDay(validUntil),
    net: net.toFixed(),
    tax: tax.toFixed(),
    gross: gross.toFixed(),
    items: shown.map(({ taxPercent: _taxPercent, ...item }, index) => ({
      ...item,
      isAvailable: item.variantId === null || !missing.has(item.variantId),
      before: before[index],
    })),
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

export async function getQuoteQuery(
  id: string,
  versionNumber?: number,
): Promise<QuoteDetails | null> {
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
      currentVersionId: true,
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
      versions: {
        where: { organizationId },
        orderBy: { versionNumber: "desc" },
        select: {
          id: true,
          versionNumber: true,
          status: true,
          gross: true,
          validUntil: true,
          sentAt: true,
        },
      },
    },
  });
  if (quote === null) {
    return null;
  }
  const { company, person, currentVersionId, versions, ...rest } = quote;
  const current = versions.find((version) => version.id === currentVersionId);
  const shown =
    versionNumber === undefined
      ? current
      : versions.find((version) => version.versionNumber === versionNumber);
  if (current === undefined || shown === undefined) {
    return null;
  }
  const earlierId = versions.find(
    (version) => version.versionNumber === shown.versionNumber - 1,
  )?.id;
  const rows = await prisma.quoteVersion.findMany({
    where: {
      organizationId,
      id: { in: [shown.id, ...(earlierId === undefined ? [] : [earlierId])] },
    },
    select: versionSelect(organizationId),
  });
  const row = rows.find((version) => version.id === shown.id);
  if (row === undefined) {
    return null;
  }
  const summaries = versions.map((version) => ({
    versionNumber: version.versionNumber,
    status: statusSchema.parse(version.status),
    gross: version.gross.toFixed(),
    validUntil: dateColumnToDay(version.validUntil),
  }));
  return {
    ...rest,
    company: {
      id: company.id,
      name: company.name,
      isArchived: company.archivedAt !== null,
    },
    person: person && { id: person.id, name: nameOfPerson(person) },
    wasSent: versions.some(({ sentAt }) => sentAt !== null),
    canHaveNewVersion: newVersionRefusal(summaries) === null,
    currentVersionNumber: current.versionNumber,
    versions: summaries,
    current: toVersion(row, quote.currency, {
      earlier: rows.find((version) => version.id === earlierId),
      missing: await missingProducts(context, row),
      hasPerson: person !== null,
    }),
  };
}
