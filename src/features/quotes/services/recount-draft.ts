import { dateColumnToDay } from "@/shared/lib/timezone";
import type { ApprovalReason } from "../contracts/approval-reason";
import { draftContent } from "./draft-content";
import type { FoundVersion } from "./find-version";
import type { QuoteClient, QuoteContext } from "./quote-client";
import { asTyped, readItems, type SavedItem } from "./saved-items";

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
