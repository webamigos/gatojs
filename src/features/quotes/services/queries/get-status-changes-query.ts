import "server-only";

import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import { availableTransitions } from "@/features/workflows/server";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { quoteWorkflow } from "../../quote-workflow";
import { quoteScope } from "../quote-scope";

export async function getStatusChangesQuery(
  quoteId: string,
): Promise<TransitionView[]> {
  const context = await requirePermission("quotes.view");
  const { organizationId } = context;
  const quote = isId(quoteId)
    ? await prisma.quote.findFirst({
        where: quoteScope.where(context, {
          id: quoteId,
          organizationId,
          archivedAt: null,
        }),
        select: { currentVersion: true },
      })
    : null;
  return quote?.currentVersion
    ? availableTransitions(quoteWorkflow, context, quote.currentVersion)
    : [];
}
