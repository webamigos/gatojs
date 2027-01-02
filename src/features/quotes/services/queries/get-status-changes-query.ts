import "server-only";

import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import { availableTransitions } from "@/features/workflows/server";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { STATUS_CHANGES } from "../../contracts/change-status.schemas";
import { quoteWorkflow } from "../../quote-workflow";
import { quoteScope } from "../quote-scope";
import { shownVersionId } from "../shown-version";

export async function getStatusChangesQuery(
  quoteId: string,
  versionNumber?: number,
): Promise<TransitionView[]> {
  const context = await requirePermission("quotes.view");
  const { organizationId } = context;
  const versionId = await shownVersionId(context, quoteId, versionNumber);
  const version =
    versionId === null
      ? null
      : await prisma.quoteVersion.findFirst({
          where: {
            id: versionId,
            organizationId,
            quote: {
              ...quoteScope.every("the line above checked who may see it"),
              organizationId,
              archivedAt: null,
            },
          },
        });
  if (version === null) {
    return [];
  }
  const transitions = await availableTransitions(
    quoteWorkflow,
    context,
    version,
  );
  // WHY: the menu runs one command. Sending has its own, because it also makes the link.
  return transitions.filter(({ name }) =>
    STATUS_CHANGES.some((change) => change === name),
  );
}
