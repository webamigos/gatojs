import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import {
  deliveryIdSchema,
  deliveryListSchema,
} from "../../contracts/webhook.schemas";
import type {
  WebhookAttemptRow,
  WebhookDeliveryDetails,
  WebhookDeliveryPage,
  WebhookDeliveryRow,
} from "../../contracts/webhook.types";
import { isAddressError, publicDeliveryError } from "../delivery-error";
import { TEST_MESSAGE_TYPE } from "../message";

const PAGE_SIZE = 50;
// WHY: a Date drops the microseconds that PostgreSQL stores.
const DATE_PRECISION_MS = 1;
const EMPTY_PAGE: WebhookDeliveryPage = { items: [], nextCursor: null };

const DELIVERY_FIELDS = {
  id: true,
  status: true,
  attempts: true,
  lastStatusCode: true,
  lastError: true,
  createdAt: true,
  event: { select: { type: true } },
} as const;

const ATTEMPT_FIELDS = {
  number: true,
  startedAt: true,
  durationMs: true,
  statusCode: true,
  error: true,
  responseSnippet: true,
} as const;

type StoredDelivery = Prisma.WebhookDeliveryGetPayload<{
  select: typeof DELIVERY_FIELDS;
}>;

function toRow({
  event,
  lastError,
  ...delivery
}: StoredDelivery): WebhookDeliveryRow {
  return {
    ...delivery,
    type: event?.type ?? TEST_MESSAGE_TYPE,
    lastError: publicDeliveryError(lastError),
  };
}

type StoredAttempt = Prisma.WebhookAttemptGetPayload<{
  select: typeof ATTEMPT_FIELDS;
}>;

// WHY: a lookup takes different times for an internal name and for a missing one.
function toAttemptRow({
  error,
  durationMs,
  ...attempt
}: StoredAttempt): WebhookAttemptRow {
  return {
    ...attempt,
    durationMs: isAddressError(error) ? null : durationMs,
    error: publicDeliveryError(error),
  };
}

// WHY: Prisma finds the cursor by its id alone, also a delivery outside this list.
async function findInList(
  id: string,
  organizationId: string,
  endpointId: string,
): Promise<{ id: string; createdAt: Date } | null> {
  return prisma.webhookDelivery.findFirst({
    where: { id, organizationId, endpointId },
    select: { id: true, createdAt: true },
  });
}

function upperBound(createdAt: Date): Date {
  return new Date(createdAt.getTime() + DATE_PRECISION_MS);
}

export async function listWebhookDeliveries(input: {
  endpointId: string;
  cursor?: string;
}): Promise<WebhookDeliveryPage> {
  const { organizationId } = await requirePermission("webhooks.manage");
  const parsed = deliveryListSchema.safeParse(input);
  if (!parsed.success) {
    return EMPTY_PAGE;
  }
  const { endpointId, cursor } = parsed.data;
  const lastSeen =
    cursor && (await findInList(cursor, organizationId, endpointId));
  if (lastSeen === null) {
    return EMPTY_PAGE;
  }
  const found = await prisma.webhookDelivery.findMany({
    where: {
      organizationId,
      endpointId,
      ...(lastSeen && { createdAt: { lte: upperBound(lastSeen.createdAt) } }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    ...(lastSeen && { cursor: { id: lastSeen.id }, skip: 1 }),
    select: DELIVERY_FIELDS,
  });
  const items = found.slice(0, PAGE_SIZE).map(toRow);
  const hasMore = found.length > PAGE_SIZE;
  return { items, nextCursor: hasMore ? items[PAGE_SIZE - 1].id : null };
}

export async function getWebhookDelivery(
  deliveryId: unknown,
): Promise<WebhookDeliveryDetails | null> {
  const { organizationId } = await requirePermission("webhooks.manage");
  const parsed = deliveryIdSchema.safeParse({ deliveryId });
  if (!parsed.success) {
    return null;
  }
  const found = await prisma.webhookDelivery.findFirst({
    where: { id: parsed.data.deliveryId, organizationId },
    select: {
      ...DELIVERY_FIELDS,
      attemptLog: {
        where: { organizationId },
        select: ATTEMPT_FIELDS,
        orderBy: [{ startedAt: "asc" }, { number: "asc" }],
      },
    },
  });
  if (found === null) {
    return null;
  }
  const { attemptLog, ...delivery } = found;
  return {
    ...toRow(delivery),
    attemptLog: attemptLog.map(toAttemptRow),
  };
}
