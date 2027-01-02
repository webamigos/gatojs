import "server-only";

import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import { availableTransitions } from "@/features/workflows/server";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { inquiryWorkflow } from "../../inquiry-workflow";

export async function getStatusChangesQuery(
  id: string,
): Promise<TransitionView[]> {
  const context = await requirePermission("inquiries.view");
  const inquiry = isId(id)
    ? await prisma.inquiry.findFirst({
        where: { id, organizationId: context.organizationId },
      })
    : null;
  return inquiry === null
    ? []
    : availableTransitions(inquiryWorkflow, context, inquiry);
}
