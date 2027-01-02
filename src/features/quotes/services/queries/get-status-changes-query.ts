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
  throw new Error("not implemented");
}
