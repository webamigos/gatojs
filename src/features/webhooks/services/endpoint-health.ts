import "server-only";

import { trackAudit } from "@/shared/lib/audit";
import { emitEvent } from "@/shared/lib/events";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import {
  mailedErrorSchema,
  type EndpointDisabledProps,
} from "../contracts/disabled-email.schemas";
import { publicDeliveryError } from "./delivery-error";
import {
  endpointPageUrl,
  mailEndpointDisabled,
} from "./endpoint-disabled-mail";
import type { WebhookTransaction } from "./transaction";

const FAILURES_TO_DISABLE = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const FAILING_MS_TO_DISABLE = 5 * DAY_MS;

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

type ReportDisabled = () => Promise<void>;

function failingMs(
  {
    lastSuccessAt,
    createdAt,
  }: Pick<EndpointHealth, "lastSuccessAt" | "createdAt">,
  now: Date,
): number {
  const failingSince = Math.max(
    lastSuccessAt?.getTime() ?? 0,
    createdAt.getTime(),
  );
  return now.getTime() - failingSince;
}

export function shouldAutoDisable(
  endpoint: EndpointHealth,
  now: Date,
): boolean {
  return (
    endpoint.consecutiveFailures >= FAILURES_TO_DISABLE &&
    failingMs(endpoint, now) >= FAILING_MS_TO_DISABLE
  );
}

// WHY: a result writes its delivery before the endpoint, and a disable writes them the other
// way round; without one lock per endpoint the two could deadlock.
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

async function lastAttemptError(
  tx: WebhookTransaction,
  { endpointId, organizationId }: EndpointRef,
): Promise<string> {
  const attempt = await tx.webhookAttempt.findFirst({
    where: { organizationId, delivery: { endpointId }, error: { not: null } },
    orderBy: { startedAt: "desc" },
    select: { error: true },
  });
  return publicDeliveryError(attempt?.error ?? "unknown");
}

async function noticeProps(
  tx: WebhookTransaction,
  ref: EndpointRef,
  reason: DisableReason,
  now: Date,
): Promise<EndpointDisabledProps> {
  const { endpointId: id, organizationId } = ref;
  const endpoint = await tx.webhookEndpoint.findFirstOrThrow({
    where: { id, organizationId },
    select: {
      url: true,
      description: true,
      lastSuccessAt: true,
      createdAt: true,
    },
  });
  return {
    description: endpoint.description,
    host: new URL(endpoint.url).host,
    days:
      reason === "gone" ? null : Math.floor(failingMs(endpoint, now) / DAY_MS),
    error: mailedErrorSchema.parse(await lastAttemptError(tx, ref)),
    url: endpointPageUrl(id),
  };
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
  reason: DisableReason,
  now: Date,
): Promise<ReportDisabled | null> {
  const { endpointId, organizationId } = ref;
  const disabled = await tx.webhookEndpoint.updateMany({
    where: { id: endpointId, organizationId, enabled: true },
    data: { enabled: false, disabledReason: reason, disabledAt: now },
  });
  await cancelWaitingDeliveries(tx, ref);
  if (disabled.count === 0) {
    return null;
  }
  const notice = await noticeProps(tx, ref, reason, now);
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
    await mailEndpointDisabled(organizationId, notice);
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
    return disableLockedEndpoint(tx, ref, reason, new Date());
  });
  await report?.();
}
