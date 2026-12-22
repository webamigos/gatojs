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

function shownError(code: string | null): string | null {
  return code === null ? null : publicDeliveryError(code);
}

function toRow({
  event,
  lastError,
  ...delivery
}: StoredDelivery): WebhookDeliveryRow {
  return {
    ...delivery,
    type: event?.type ?? TEST_MESSAGE_TYPE,
    lastError: shownError(lastError),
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
    error: shownError(error),
  };
}

// WHY: Prisma finds the cursor by its id alone, also a delivery outside this list.
async function isInList(
  id: string,
  organizationId: string,
  endpointId: string,
): Promise<boolean> {
  const found = await prisma.webhookDelivery.findFirst({
    where: { id, organizationId, endpointId },
    select: { id: true },
  });
  return found !== null;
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
  if (
    cursor !== undefined &&
    !(await isInList(cursor, organizationId, endpointId))
  ) {
    return EMPTY_PAGE;
  }
  const found = await prisma.webhookDelivery.findMany({
    where: { organizationId, endpointId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    ...(cursor !== undefined && { cursor: { id: cursor }, skip: 1 }),
    select: DELIVERY_FIELDS,
  });
  const items = found.slice(0, PAGE_SIZE).map(toRow);
  const hasMore = found.length > PAGE_SIZE;
  return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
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
