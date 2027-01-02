import { startWorkflow } from "@/features/workflows/api";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { quoteWorkflow } from "../quote-workflow";
import type { DraftContent } from "./draft-content";
import type { QuoteClient } from "./quote-client";
import { quoteScope } from "./quote-scope";

interface NewVersion {
  quote: { id: string; number: string };
  versionNumber: number;
  content: DraftContent;
}

export async function insertVersion(
  tx: QuoteClient,
  context: OrgContext,
  { quote, versionNumber, content }: NewVersion,
): Promise<string> {
  const { organizationId, userId } = context;
  const { id: versionId } = await tx.quoteVersion.create({
    data: {
      ...content.version,
      organizationId,
      quoteId: quote.id,
      quoteNumber: quote.number,
      versionNumber,
      createdById: userId,
    },
    select: { id: true },
  });
  await tx.quoteItem.createMany({
    data: content.items.map((item) => ({ ...item, versionId })),
  });
  await tx.quote.updateMany({
    where: {
      ...quoteScope.every("the caller has just made or locked this quote"),
      id: quote.id,
      organizationId,
      archivedAt: null,
    },
    data: { currentVersionId: versionId },
  });
  await startWorkflow(tx, quoteWorkflow, context, versionId);
  return versionId;
}
