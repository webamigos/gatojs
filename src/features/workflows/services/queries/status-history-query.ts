import "server-only";

import type { StatusChange } from "@/generated/prisma/client";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import type {
  StatusHistory,
  StatusHistoryActor,
} from "../../contracts/status-view.types";
import type { Workflow } from "../../define-workflow";
import { keptValueTexts } from "../kept-value-texts";
import { findRecordKey } from "../status-model";

const MAX_ROWS = 100;
const IMPORT_SOURCE = "import";

type ChangeAuthor = Pick<StatusChange, "source" | "serviceMode"> & {
  actor: { name: string } | null;
};

function actorOf({
  source,
  serviceMode,
  actor,
}: ChangeAuthor): StatusHistoryActor {
  if (source === "system") {
    return { kind: "system" };
  }
  if (source === "external") {
    return { kind: "external" };
  }
  if (serviceMode) {
    return { kind: "support" };
  }
  return actor === null
    ? { kind: "deleted" }
    : { kind: "user", name: actor.name };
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
  const found = await prisma.statusChange.findMany({
    where: {
      organizationId: key.organizationId,
      workflow: workflow.key,
      recordId: key.id,
    },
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
      keptValues: true,
      importedAuthor: true,
      actor: { select: { name: true } },
    },
  });
  const textsOf = await keptValueTexts(workflow);
  return {
    rows: found
      .slice(0, MAX_ROWS)
      .map(
        ({
          source,
          serviceMode,
          impersonatedBy,
          actor,
          keptValues,
          importedAuthor,
          ...change
        }) => {
          const values = textsOf({ transition: change.transition, keptValues });
          const origin =
            source === IMPORT_SOURCE
              ? {
                  actor: { kind: "system" } as const,
                  support: false,
                  imported: { author: importedAuthor },
                }
              : {
                  actor: actorOf({ source, serviceMode, actor }),
                  support: serviceMode || impersonatedBy !== null,
                };
          return {
            ...change,
            ...origin,
            ...(values.length > 0 && { values }),
          };
        },
      ),
    limited: found.length > MAX_ROWS,
  };
}
