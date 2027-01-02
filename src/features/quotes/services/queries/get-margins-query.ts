import "server-only";

import { marginFacts, type MarginFacts } from "@/features/catalog/api";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { quoteScope } from "../quote-scope";

export async function getMarginsQuery(
  quoteId: string,
): Promise<ReadonlyMap<string, MarginFacts | null>> {
  const context = await requirePermission("quotes.view");
  await requirePermission("catalog.view-costs");
  const { organizationId } = context;
  const quote = isId(quoteId)
    ? await prisma.quote.findFirst({
        where: quoteScope.where(context, {
          id: quoteId,
          organizationId,
          archivedAt: anyArchiveState,
        }),
        select: {
          currency: true,
          currentVersion: {
            select: {
              items: {
                where: { organizationId },
                select: {
                  id: true,
                  variantId: true,
                  quantity: true,
                  net: true,
                },
              },
            },
          },
        },
      })
    : null;
  const items = quote?.currentVersion?.items ?? [];
  const facts = await marginFacts(prisma, context, {
    currency: quote?.currency ?? "",
    lines: items.map(({ variantId, quantity, net }) => ({
      variantId,
      quantity: quantity.toFixed(),
      net: net.toFixed(),
    })),
  });
  return new Map(items.map(({ id }, index) => [id, facts[index]]));
}
