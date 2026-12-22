import { setRequestLocale } from "next-intl/server";
import { WebhookEndpointsTable } from "@/features/webhooks/components/webhook-endpoints-table";
import { webhookEventOptions } from "@/features/webhooks/services/event-options";
import { listWebhookEndpoints } from "@/features/webhooks/services/queries/endpoint-queries";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface WebhooksPageProps {
  params: Promise<{ locale: string }>;
}

export default async function WebhooksPage({ params }: WebhooksPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("webhooks.manage");

  const endpoints = await listWebhookEndpoints();

  return (
    <WebhookEndpointsTable
      endpoints={endpoints}
      events={webhookEventOptions()}
      impersonating={context.impersonatedBy !== null}
    />
  );
}
