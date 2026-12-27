import type { JobContext, JobScope } from "@/shared/lib/jobs";
import { JobFailure } from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  deleteObject,
  listObjects,
  organizationScope,
} from "@/features/storage/api";
import { listUploadPurposes } from "../upload-purposes";

const MS_PER_HOUR = 3_600_000;

async function findOrphanKeysInNamespace(
  organizationId: string,
  namespace: string,
  cutoff: Date,
): Promise<string[]> {
  const scope = organizationScope({ organizationId });
  const orphans: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await listObjects(scope, namespace, { cursor });
    const candidates = page.items
      .filter((item) => item.lastModified < cutoff)
      .map((item) => item.key);
    const rows = await prisma.upload.findMany({
      where: { organizationId, key: { in: candidates } },
      select: { key: true },
    });
    const referenced = new Set(rows.map((row) => row.key));
    orphans.push(...candidates.filter((key) => !referenced.has(key)));
    cursor = page.cursor;
  } while (cursor !== undefined);
  return orphans;
}

async function findOrphanKeys(
  organizationId: string,
  cutoff: Date,
): Promise<string[]> {
  const orphans: string[] = [];
  for (const purpose of listUploadPurposes()) {
    orphans.push(
      ...(await findOrphanKeysInNamespace(organizationId, purpose.key, cutoff)),
    );
  }
  return orphans;
}

export async function deleteOrphanedUploads(
  payload: { graceHours: number; maxObjectsPerRun: number },
  ctx: JobContext<JobScope>,
): Promise<void> {
  const { organizationId } = ctx;
  if (organizationId === undefined) {
    throw new Error("uploads.orphans needs an organization job context");
  }
  const cutoff = new Date(
    ctx.enqueuedAt.getTime() - payload.graceHours * MS_PER_HOUR,
  );
  const planned = await findOrphanKeys(organizationId, cutoff);
  if (planned.length > payload.maxObjectsPerRun) {
    logger.error("Orphan cleanup aborted: too many objects planned", {
      organizationId,
      planned: planned.length,
      limit: payload.maxObjectsPerRun,
    });
    throw new JobFailure(
      `Orphan cleanup planned ${planned.length} deletions, limit is ${payload.maxObjectsPerRun}`,
      { retryable: false },
    );
  }
  for (const key of planned) {
    ctx.signal.throwIfAborted();
    await deleteObject(organizationScope({ organizationId }), key);
  }
  if (planned.length > 0) {
    logger.info("Deleted orphaned uploads", {
      organizationId,
      deleted: planned.length,
    });
  }
}
