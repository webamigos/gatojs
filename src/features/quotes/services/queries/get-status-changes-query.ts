import "server-only";

import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import { availableTransitions } from "@/features/workflows/server";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { STATUS_CHANGES } from "../../contracts/change-status.schemas";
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
  if (!quote?.currentVersion) {
    return [];
  }
  const transitions = await availableTransitions(
    quoteWorkflow,
    context,
    quote.currentVersion,
  );
  // WHY: the menu runs one command. Sending has its own, because it also makes the link.
  return transitions.filter(({ name }) =>
    STATUS_CHANGES.some((change) => change === name),
  );
}
