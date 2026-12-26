import "server-only";

import type { Prisma, StatusChange } from "@/generated/prisma/client";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import type {
  StatusHistory,
  StatusHistoryActor,
} from "../../contracts/status-view.types";
import type { Workflow } from "../../define-workflow";
import { findRecordKey } from "../status-model";

const MAX_ROWS = 100;

type Origin = Pick<StatusChange, "source" | "serviceMode">;

function isNamed({ source, serviceMode }: Origin): boolean {
  return source !== "system" && !serviceMode;
}

function actorOf(
  { source, serviceMode }: Origin,
  name: string | undefined,
): StatusHistoryActor {
  if (source === "system") {
    return { kind: "system" };
  }
  if (serviceMode) {
    return { kind: "support" };
  }
  return name === undefined ? { kind: "deleted" } : { kind: "user", name };
}

export async function getStatusHistoryQuery(
  workflow: Workflow,
  recordId: string,
): Promise<StatusHistory> {
  const context = await requireModuleAccess(workflow.module);
  const key = findRecordKey(context, recordId);
  if (key === null) {
    return { rows: [], limited: false };
  }
  const where = {
    organizationId: key.organizationId,
    workflow: workflow.key,
    recordId: key.id,
  } satisfies Prisma.StatusChangeWhereInput;
  const found = await prisma.statusChange.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_ROWS + 1,
    select: {
      id: true,
      transition: true,
      fromStatus: true,
      toStatus: true,
      reason: true,
      createdAt: true,
      source: true,
      serviceMode: true,
      impersonatedBy: true,
    },
  });
  const changes = found.slice(0, MAX_ROWS);
  // WHY: a second read, so that the name of a support person never leaves the database.
  const named = await prisma.statusChange.findMany({
    where: {
      ...where,
      id: { in: changes.filter(isNamed).map(({ id }) => id) },
    },
    select: { id: true, actor: { select: { name: true } } },
  });
  const names = new Map(named.map(({ id, actor }) => [id, actor?.name]));
  return {
    rows: changes.map(({ source, serviceMode, impersonatedBy, ...change }) => ({
      ...change,
      actor: actorOf({ source, serviceMode }, names.get(change.id)),
      support: serviceMode || impersonatedBy !== null,
    })),
    limited: found.length > MAX_ROWS,
  };
}
