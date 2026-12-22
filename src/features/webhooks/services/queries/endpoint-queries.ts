import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { endpointIdSchema } from "../../contracts/webhook.schemas";
import type { WebhookEndpointRow } from "../../contracts/webhook.types";

const ENDPOINT_FIELDS = {
  id: true,
  url: true,
  description: true,
  events: true,
  enabled: true,
  disabledReason: true,
  lastSuccessAt: true,
  createdAt: true,
} as const;

export async function listWebhookEndpoints(): Promise<WebhookEndpointRow[]> {
  const { organizationId } = await requirePermission("webhooks.manage");
  return prisma.webhookEndpoint.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    select: ENDPOINT_FIELDS,
  });
}

export async function getWebhookEndpoint(
  id: string,
): Promise<WebhookEndpointRow | null> {
  const { organizationId } = await requirePermission("webhooks.manage");
  const parsed = endpointIdSchema.safeParse({ id });
  if (!parsed.success) {
    return null;
  }
  return prisma.webhookEndpoint.findFirst({
    where: { id: parsed.data.id, organizationId },
    select: ENDPOINT_FIELDS,
  });
}
