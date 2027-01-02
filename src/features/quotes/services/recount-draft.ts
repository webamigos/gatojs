import { dateColumnToDay } from "@/shared/lib/timezone";
import type { ApprovalReason } from "../contracts/approval-reason";
import type { QuoteItemInput } from "../contracts/quote.schemas";
import { draftContent } from "./draft-content";
import type { FoundVersion } from "./find-version";
import type { QuoteClient, QuoteContext } from "./quote-client";

const ITEM = {
  variantId: true,
  code: true,
  name: true,
  description: true,
  unitName: true,
  quantity: true,
  listPrice: true,
  unitPrice: true,
  discountPercent: true,
  net: true,
  taxRateId: true,
  taxPercent: true,
} as const;

async function readItems(
  tx: QuoteClient,
  { organizationId }: QuoteContext,
  versionId: string,
) {
  const rows = await tx.quoteItem.findMany({
    where: { organizationId, versionId },
    orderBy: { position: "asc" },
    select: ITEM,
  });
  return rows.map((row) => ({
    ...row,
    quantity: row.quantity.toFixed(),
    listPrice: row.listPrice?.toFixed() ?? null,
    unitPrice: row.unitPrice.toFixed(),
    discountPercent: row.discountPercent.toFixed(),
    net: row.net.toFixed(),
    taxPercent: row.taxPercent.toFixed(),
  }));
}

type SavedItem = Awaited<ReturnType<typeof readItems>>[number];

function asTyped(item: SavedItem): QuoteItemInput {
  const { variantId, quantity, discountPercent, listPrice, unitPrice } = item;
  if (variantId !== null) {
    return {
      variantId,
      quantity,
      discountPercent,
      ...(listPrice === null && { unitPrice }),
    };
  }
  const { code, name, description, unitName, taxRateId } = item;
  return {
    variantId,
    code,
    name,
    description,
    unitName,
    quantity,
    unitPrice,
    discountPercent,
    taxRateId,
  };
}

function amountsOf({
  listPrice,
  unitPrice,
  net,
  taxRateId,
  taxPercent,
}: Pick<
  SavedItem,
  "listPrice" | "unitPrice" | "net" | "taxRateId" | "taxPercent"
>): string {
  return JSON.stringify([listPrice, unitPrice, net, taxRateId, taxPercent]);
}

export interface Recounted {
  arePricesChanged: boolean;
  gross: string;
  reasons: ApprovalReason[];
}

// WHY: with the same amounts only the reasons are saved, so the names stay as the person saw them.
export async function recountDraft(
  tx: QuoteClient,
  context: QuoteContext,
  { id: versionId, quote, ...saved }: FoundVersion,
): Promise<Recounted> {
  const { organizationId } = context;
  const { companyId, currency } = quote;
  const { introduction, terms, internalNote } = saved;
  const items = await readItems(tx, context, versionId);
  const content = await draftContent(
    tx,
    context,
    {
      companyId,
      currency,
      items: items.map(asTyped),
      validUntil: dateColumnToDay(saved.validUntil),
      introduction,
      terms,
      internalNote,
    },
    { mayCompanyBeArchived: true, isPriceOfListTaken: true },
  );
  const reasons = content.version.approvalReasons;
  const arePricesChanged =
    content.version.net !== saved.net ||
    content.version.tax !== saved.tax ||
    content.items.some(
      (item, index) => amountsOf(item) !== amountsOf(items[index]),
    );
  const version = { id: versionId, organizationId };
  if (arePricesChanged) {
    await tx.quoteVersion.updateMany({ where: version, data: content.version });
    await tx.quoteItem.deleteMany({ where: { versionId, organizationId } });
    await tx.quoteItem.createMany({
      data: content.items.map((item) => ({ ...item, versionId })),
    });
  } else if (reasons.join() !== saved.approvalReasons.join()) {
    await tx.quoteVersion.updateMany({
      where: version,
      data: { approvalReasons: reasons },
    });
  }
  return { arePricesChanged, gross: content.version.gross, reasons };
}
