import "server-only";

import { marginFacts, type MarginFacts } from "@/features/catalog/api";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { quoteScope } from "../quote-scope";
import { shownVersionId } from "../shown-version";

export async function getMarginsQuery(
  quoteId: string,
  versionNumber?: number,
): Promise<ReadonlyMap<string, MarginFacts | null>> {
  const context = await requirePermission("quotes.view");
  await requirePermission("catalog.view-costs");
  const { organizationId } = context;
  const versionId = await shownVersionId(context, quoteId, versionNumber);
  const version =
    versionId === null
      ? null
      : await prisma.quoteVersion.findFirst({
          where: { id: versionId, organizationId },
          select: {
            quote: {
              select: {
                ...quoteScope.every("the line above checked who may see it"),
                currency: true,
              },
            },
            items: {
              where: { organizationId },
              select: { id: true, variantId: true, quantity: true, net: true },
            },
          },
        });
  const items = version?.items ?? [];
  const facts = await marginFacts(prisma, context, {
    currency: version?.quote.currency ?? "",
    lines: items.map(({ variantId, quantity, net }) => ({
      variantId,
      quantity: quantity.toFixed(),
      net: net.toFixed(),
    })),
  });
  return new Map(items.map(({ id }, index) => [id, facts[index]]));
}
