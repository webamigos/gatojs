import "server-only";

import { logger } from "@/shared/lib/logger";
import type { StatusView } from "../contracts/status-view.types";
import type { Workflow } from "../define-workflow";
import { workflowLabels } from "./workflow-labels";

type StatusViews = Readonly<Partial<Record<string, StatusView>>>;

const MAX_LOGGED_STATUSES = 1_000;

const workflowKeys = new WeakMap<StatusViews, string>();
const loggedStatuses = new Set<string>();

function logUnknownStatus(workflow: string | null, status: string): void {
  const entry = `${workflow} ${status}`;
  if (loggedStatuses.has(entry) || loggedStatuses.size >= MAX_LOGGED_STATUSES) {
    return;
  }
  loggedStatuses.add(entry);
  logger.warn("A record has a status that its workflow does not declare", {
    code: "WORKFLOW_STATUS_UNKNOWN",
    workflow,
    status,
  });
}

export async function getStatusViews(
  workflow: Workflow,
): Promise<Partial<Record<string, StatusView>>> {
  const label = await workflowLabels(workflow);
  const views = Object.fromEntries(
    Object.entries(workflow.statuses).map(([status, { labelKey, badge }]) => [
      status,
      { label: label(labelKey), badge },
    ]),
  );
  workflowKeys.set(views, workflow.key);
  return views;
}

export function statusView(views: StatusViews, status: string): StatusView {
  const view = Object.hasOwn(views, status) ? views[status] : undefined;
  if (view !== undefined) {
    return view;
  }
  // WHY: a copy of the views is not in the map, and an old status must not break the page.
  logUnknownStatus(workflowKeys.get(views) ?? null, status);
  return { label: status, badge: "outline" };
}
