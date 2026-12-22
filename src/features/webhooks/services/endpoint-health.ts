import "server-only";

import { trackAudit } from "@/shared/lib/audit";
import { emitEvent } from "@/shared/lib/events";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { mailedErrorSchema } from "../contracts/disabled-email.schemas";
import { publicDeliveryError } from "./delivery-error";
import {
  endpointPageUrl,
  mailEndpointDisabled,
} from "./endpoint-disabled-mail";
import type { WebhookTransaction } from "./transaction";

const FAILURES_TO_DISABLE = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const FAILING_MS_TO_DISABLE = 5 * DAY_MS;
const NOTICE_INTERVAL_MS = DAY_MS;

export type DisableReason = "failures" | "gone";

interface EndpointHealth {
  consecutiveFailures: number;
  lastSuccessAt: Date | null;
  firstFailureAt: Date | null;
  createdAt: Date;
}

interface EndpointRef {
  endpointId: string;
  organizationId: string;
}

interface Disabling {
  reason: DisableReason;
  error: string | null;
  now: Date;
}

type ReportDisabled = () => Promise<void>;

function failingMs(firstFailureAt: Date | null, now: Date): number {
  return firstFailureAt === null ? 0 : now.getTime() - firstFailureAt.getTime();
}

export function shouldAutoDisable(
  endpoint: EndpointHealth,
  now: Date,
): boolean {
  return (
    endpoint.consecutiveFailures >= FAILURES_TO_DISABLE &&
    failingMs(endpoint.firstFailureAt, now) >= FAILING_MS_TO_DISABLE
  );
}

// WHY: a result writes its delivery before the endpoint, and a disable or a delete the other way
// round, so they could deadlock without this lock. It also keeps the url still while a result is
// saved.
export async function lockEndpoint(
  tx: WebhookTransaction,
  { endpointId, organizationId }: EndpointRef,
): Promise<void> {
  await lockForOrganization(
    tx,
    organizationId,
    `webhooks.endpoint:${endpointId}`,
  );
}

function isNoticeDue(lastNoticeAt: Date | null, now: Date): boolean {
  return (
    lastNoticeAt === null ||
    now.getTime() - lastNoticeAt.getTime() >= NOTICE_INTERVAL_MS
  );
}

function failingDays(firstFailureAt: Date | null, now: Date): number {
  return Math.floor(failingMs(firstFailureAt, now) / DAY_MS);
}

async function notifyManagers(
  tx: WebhookTransaction,
  { endpointId: id, organizationId }: EndpointRef,
  { reason, error, now }: Disabling,
): Promise<void> {
  const { url, description, firstFailureAt, disabledNoticeAt } =
    await tx.webhookEndpoint.findFirstOrThrow({
      where: { id, organizationId },
      select: {
        url: true,
        description: true,
        firstFailureAt: true,
        disabledNoticeAt: true,
      },
    });
  if (!isNoticeDue(disabledNoticeAt, now)) {
    return;
  }
  await mailEndpointDisabled(tx, organizationId, {
    description,
    host: new URL(url).host,
    days: reason === "gone" ? null : failingDays(firstFailureAt, now),
    error: mailedErrorSchema.parse(publicDeliveryError(error ?? "unknown")),
    url: endpointPageUrl(id),
  });
  // WHY: sendEmail swallows a database error, which aborts the transaction; a write after it
  // throws then, while a commit would silently roll everything back.
  await tx.webhookEndpoint.updateMany({
    where: { id, organizationId },
    data: { disabledNoticeAt: now },
  });
}

// WHY: the canceled deliveries keep their claims, so a send in flight still recognizes its own.
async function cancelWaitingDeliveries(
  tx: WebhookTransaction,
  { endpointId, organizationId }: EndpointRef,
): Promise<void> {
  await tx.webhookDelivery.updateMany({
    where: { endpointId, organizationId, status: "pending" },
    data: { status: "canceled" },
  });
}

export async function disableLockedEndpoint(
  tx: WebhookTransaction,
  ref: EndpointRef,
  disabling: Disabling,
): Promise<ReportDisabled | null> {
  const { endpointId, organizationId } = ref;
  const { reason, now } = disabling;
  const disabled = await tx.webhookEndpoint.updateMany({
    where: { id: endpointId, organizationId, enabled: true },
    data: { enabled: false, disabledReason: reason, disabledAt: now },
  });
  await cancelWaitingDeliveries(tx, ref);
  if (disabled.count === 0) {
    return null;
  }
  await notifyManagers(tx, ref, disabling);
  const emitted = await emitEvent(
    { organizationId, actorUserId: null },
    "webhooks.endpoint-disabled",
    { endpointId, reason },
    { tx },
  );
  return async () => {
    await emitted.afterCommit();
    await trackAudit({
      organizationId,
      actorUserId: null,
      action: "webhook.endpoint_auto_disabled",
      entityType: "webhook_endpoint",
      entityId: endpointId,
      newData: { reason },
    });
  };
}

export async function disableEndpoint(
  endpointId: string,
  reason: DisableReason,
  { organizationId }: OrganizationJobContext,
): Promise<void> {
  const ref = { endpointId, organizationId };
  const report = await prisma.$transaction(async (tx) => {
    await lockEndpoint(tx, ref);
    return disableLockedEndpoint(tx, ref, {
      reason,
      error: null,
      now: new Date(),
    });
  });
  await report?.();
}
