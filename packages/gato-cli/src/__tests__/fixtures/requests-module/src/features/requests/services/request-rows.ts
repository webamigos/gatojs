import type { Request } from "@/generated/prisma/client";
import {
  approvalProgress,
  availableTransitions,
  getStatusViews,
  loadApprovals,
  statusView,
} from "@/features/workflows/server";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { RequestRow } from "../contracts/request.types";
import { requestWorkflow } from "../request-workflow";
import { countOpenItems } from "./open-items";

export async function requestRows(
  context: OrgContext,
  requests: readonly Request[],
): Promise<RequestRow[]> {
  const [views, approvals, openItems] = await Promise.all([
    getStatusViews(requestWorkflow),
    loadApprovals(requestWorkflow, context, requests),
    countOpenItems(
      context,
      requests.map(({ id }) => id),
    ),
  ]);
  return Promise.all(
    requests.map(async (request) => {
      const [progress, transitions] = await Promise.all([
        approvalProgress(requestWorkflow, context, request, approvals),
        availableTransitions(requestWorkflow, context, request, approvals),
      ]);
      return {
        id: request.id,
        number: request.number,
        title: request.title,
        amount: request.amount,
        createdAt: request.createdAt,
        status: request.status,
        statusView: statusView(views, request.status),
        approvalNote: progress?.label,
        transitions,
        archiveReason: request.archiveReason,
        openItems: openItems.get(request.id) ?? 0,
      };
    }),
  );
}
