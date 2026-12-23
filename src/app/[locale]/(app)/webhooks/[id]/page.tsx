import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { EndpointDetail } from "@/features/webhooks/components/endpoint-detail";
import { deliveryIdSchema } from "@/features/webhooks/contracts/webhook.schemas";
import type {
  WebhookDeliveryDetails,
  WebhookDeliveryPage,
} from "@/features/webhooks/contracts/webhook.types";
import { webhookEventOptions } from "@/features/webhooks/services/event-options";
import {
  getWebhookDelivery,
  listWebhookDeliveries,
} from "@/features/webhooks/services/queries/delivery-queries";
import { getWebhookEndpoint } from "@/features/webhooks/services/queries/endpoint-queries";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";

interface WebhookEndpointPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function WebhookEndpointPage({
  params,
}: WebhookEndpointPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("webhooks.manage");

  const endpoint = await getWebhookEndpoint(id);
  if (endpoint === null) {
    notFound();
  }
  const deliveries = await listWebhookDeliveries({ endpointId: id });

  async function loadOlder(cursor: unknown): Promise<WebhookDeliveryPage> {
    "use server";
    const parsed = deliveryIdSchema.safeParse({ deliveryId: cursor });
    if (!parsed.success) {
      return { items: [], nextCursor: null };
    }
    const actionContext = await requirePermission("webhooks.manage");
    return runInRequestOrganization(actionContext, () =>
      listWebhookDeliveries({
        endpointId: id,
        cursor: parsed.data.deliveryId,
      }),
    );
  }

  async function loadDelivery(
    deliveryId: unknown,
  ): Promise<WebhookDeliveryDetails | null> {
    "use server";
    const actionContext = await requirePermission("webhooks.manage");
    return runInRequestOrganization(actionContext, () =>
      getWebhookDelivery(deliveryId),
    );
  }

  return (
    <EndpointDetail
      endpoint={endpoint}
      deliveries={deliveries}
      events={webhookEventOptions()}
      impersonating={context.impersonatedBy !== null}
      loadOlder={loadOlder}
      loadDelivery={loadDelivery}
    />
  );
}
