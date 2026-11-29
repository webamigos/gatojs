import type { Prisma } from "@/generated/prisma/client";
import type { JobEnqueueResult, JobOutboxEntry } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import {
  currentOrganizationScope,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { OUTBOX_CHANNEL } from "./channel";

export { OUTBOX_CHANNEL } from "./channel";

export type OutboxWriter = Pick<typeof prisma, "jobOutbox" | "$executeRaw">;

interface InsertOptions {
  tx?: OutboxWriter;
  now?: () => Date;
}

function isObjectLike(value: unknown): value is Record<string, unknown> {
  return (
    (typeof value === "object" && value !== null) || typeof value === "function"
  );
}

export function isOutboxWriter(value: unknown): value is OutboxWriter {
  return (
    isObjectLike(value) &&
    typeof value.$executeRaw === "function" &&
    isObjectLike(value.jobOutbox) &&
    typeof value.jobOutbox.createManyAndReturn === "function"
  );
}

function availableAt(entry: JobOutboxEntry, now: () => Date): Date | undefined {
  return entry.delayMs > 0
    ? new Date(now().getTime() + entry.delayMs)
    : undefined;
}

function rowData(
  entry: JobOutboxEntry,
  now: () => Date,
): Prisma.JobOutboxCreateManyInput {
  return {
    organizationId: entry.organizationId,
    job: entry.job,
    envelope: entry.envelope as Prisma.InputJsonObject,
    keyHash: entry.keyHash,
    coalesceKey: entry.coalesceKey,
    traceparent: entry.traceparent,
    availableAt: availableAt(entry, now),
  };
}

async function existingRowId(
  writer: OutboxWriter,
  entry: JobOutboxEntry,
): Promise<string> {
  const existing = await writer.jobOutbox.findFirstOrThrow({
    where: { keyHash: entry.keyHash, organizationId: entry.organizationId },
    select: { id: true },
  });
  return existing.id;
}

async function notifyRelay(writer: OutboxWriter): Promise<void> {
  // WHY: the tenant-scope guard refuses raw SQL inside an organization job;
  // the relay's poll picks such rows up instead.
  if (currentOrganizationScope() !== undefined) {
    return;
  }
  await writer.$executeRaw`SELECT pg_notify(${OUTBOX_CHANNEL}, '')`;
}

async function writeRow(
  writer: OutboxWriter,
  entry: JobOutboxEntry,
  now: () => Date,
): Promise<JobEnqueueResult> {
  const [created] = await writer.jobOutbox.createManyAndReturn({
    data: [rowData(entry, now)],
    skipDuplicates: true,
    select: { id: true },
  });
  if (created === undefined) {
    return { outboxId: await existingRowId(writer, entry), duplicate: true };
  }
  await notifyRelay(writer);
  return { outboxId: created.id, duplicate: false };
}

export async function insertOutboxRow(
  entry: JobOutboxEntry,
  options: InsertOptions = {},
): Promise<JobEnqueueResult> {
  const now = options.now ?? (() => new Date());
  const { tx } = options;
  const write = () =>
    tx === undefined
      ? prisma.$transaction((client) => writeRow(client, entry, now))
      : writeRow(tx, entry, now);
  if (entry.organizationId === null) {
    return withoutTenantScope("jobs: system job enqueue", write);
  }
  return write();
}
