import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { enqueueAttempt } from "./delivery-job";
import type { FanOutPayload } from "./fan-out-payload";
import type { WebhookTransaction } from "./transaction";

function storedData({ data }: FanOutPayload) {
  return data === null ? Prisma.DbNull : (data as Prisma.InputJsonObject);
}

async function subscribedEndpoints(
  tx: WebhookTransaction,
  organizationId: string,
  { type, occurredAt }: FanOutPayload,
): Promise<{ id: string }[]> {
  return tx.webhookEndpoint.findMany({
    where: {
      organizationId,
      enabled: true,
      events: { has: type },
      createdAt: { lte: new Date(occurredAt) },
    },
    select: { id: true },
  });
}

async function storeEvent(
  tx: WebhookTransaction,
  organizationId: string,
  payload: FanOutPayload,
): Promise<void> {
  await tx.webhookEvent.createMany({
    data: [
      {
        id: payload.eventId,
        organizationId,
        type: payload.type,
        occurredAt: new Date(payload.occurredAt),
        data: storedData(payload),
        dataBytes: payload.dataBytes ?? null,
      },
    ],
    skipDuplicates: true,
  });
}

export async function fanOutWebhookEvent(
  payload: FanOutPayload,
  ctx: OrganizationJobContext,
): Promise<{ deliveries: number }> {
  const { organizationId } = ctx;
  return prisma.$transaction(async (tx) => {
    const endpoints = await subscribedEndpoints(tx, organizationId, payload);
    if (endpoints.length === 0) {
      return { deliveries: 0 };
    }
    await storeEvent(tx, organizationId, payload);
    const deliveries = await tx.webhookDelivery.createManyAndReturn({
      data: endpoints.map(({ id }) => ({
        organizationId,
        endpointId: id,
        eventId: payload.eventId,
        nextAttemptAt: new Date(),
      })),
      skipDuplicates: true,
      select: { id: true },
    });
    for (const { id } of deliveries) {
      await enqueueAttempt(ctx.enqueue, { deliveryId: id, attempt: 1 }, { tx });
    }
    return { deliveries: deliveries.length };
  });
}
