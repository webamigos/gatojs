import type { JobContext, JobScope } from "@/shared/lib/jobs";
import { JobFailure } from "@/shared/lib/jobs";
import { enqueueJob } from "@/shared/lib/jobs/enqueue-job";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { withoutStorageScope } from "@/features/storage/api";
import { isId } from "@/shared/lib/ids";
import type { ObjectStorage } from "@/features/storage/api";

const ORGANIZATIONS_PREFIX = "orgs/";
const UNFINISHED_WRITE_LIFETIME_MS = 24 * 60 * 60 * 1000;

interface OrphanSettings {
  graceHours: number;
  maxObjectsPerRun: number;
  maxOrganizationsPerRun: number;
  purgeDeletedOrganizations: boolean;
}

async function listOrganizationIdsInStorage(
  provider: ObjectStorage,
): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await provider.listPrefixes(ORGANIZATIONS_PREFIX, { cursor });
    for (const prefix of page.prefixes) {
      const id = prefix.slice(ORGANIZATIONS_PREFIX.length, -1);
      if (isId(id) && id === id.toLowerCase()) {
        ids.push(id);
      }
    }
    cursor = page.cursor;
  } while (cursor !== undefined);
  return ids;
}

async function purgePrefix(
  provider: ObjectStorage,
  prefix: string,
): Promise<number> {
  let deleted = 0;
  let cursor: string | undefined;
  do {
    const page = await provider.list(prefix, { cursor });
    for (const item of page.items) {
      await provider.delete(item.key);
      deleted += 1;
    }
    cursor = page.cursor;
  } while (cursor !== undefined);
  return deleted;
}

async function deleteUnfinishedWrites(): Promise<void> {
  const olderThan = new Date(Date.now() - UNFINISHED_WRITE_LIFETIME_MS);
  const deleted = await withoutStorageScope(
    "uploads: remove unfinished writes",
    (provider) => provider.deleteStaleWrites(olderThan),
  );
  if (deleted > 0) {
    logger.info("Deleted unfinished writes", { deleted });
  }
}

async function purgeDeletedOrganizations(
  organizationCount: number,
  settings: OrphanSettings,
  ctx: JobContext<JobScope>,
): Promise<void> {
  if (!settings.purgeDeletedOrganizations || organizationCount === 0) {
    return;
  }
  await withoutStorageScope(
    "uploads: sweep storage of deleted organizations",
    (provider) =>
      purgeOrganizationsMissingFromDatabase(
        provider,
        settings.maxOrganizationsPerRun,
        ctx,
      ),
  );
}

async function purgeOrganizationsMissingFromDatabase(
  provider: ObjectStorage,
  maxOrganizationsPerRun: number,
  ctx: JobContext<JobScope>,
): Promise<void> {
  const idsInStorage = await listOrganizationIdsInStorage(provider);
  const existing = await prisma.organization.findMany({
    where: { id: { in: idsInStorage } },
    select: { id: true },
  });
  const existingIds = new Set(existing.map((row) => row.id));
  const planned = idsInStorage.filter((id) => !existingIds.has(id));
  if (planned.length > maxOrganizationsPerRun) {
    logger.error("Orphan purge aborted: too many organizations planned", {
      planned: planned.length,
      limit: maxOrganizationsPerRun,
    });
    throw new JobFailure(
      `Orphan purge planned ${planned.length} organizations, limit is ${maxOrganizationsPerRun}`,
      { retryable: false },
    );
  }
  let deletedObjects = 0;
  for (const id of planned) {
    ctx.signal.throwIfAborted();
    deletedObjects += await purgePrefix(
      provider,
      `${ORGANIZATIONS_PREFIX}${id}/`,
    );
  }
  if (planned.length > 0) {
    logger.info("Purged storage of deleted organizations", {
      organizations: planned.length,
      objects: deletedObjects,
    });
  }
}

export async function dispatchOrphanCleanup(
  payload: OrphanSettings,
  ctx: JobContext<JobScope>,
): Promise<void> {
  const organizations = await prisma.organization.findMany({
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  for (const { id } of organizations) {
    ctx.signal.throwIfAborted();
    await enqueueJob(
      { organizationId: id, actorUserId: null, serviceMode: false },
      "uploads.orphans",
      {
        graceHours: payload.graceHours,
        maxObjectsPerRun: payload.maxObjectsPerRun,
      },
    );
  }
  const [removal] = await Promise.allSettled([deleteUnfinishedWrites()]);
  const [purge] = await Promise.allSettled([
    purgeDeletedOrganizations(organizations.length, payload, ctx),
  ]);
  for (const outcome of [removal, purge]) {
    if (outcome.status === "rejected") {
      throw outcome.reason;
    }
  }
}
