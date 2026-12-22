"use client";

import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import type {
  WebhookDeliveryPage,
  WebhookEndpointRow,
  WebhookEventOption,
} from "../contracts/webhook.types";
import { DeliveriesTable } from "./deliveries-table";
import { EndpointActions } from "./endpoint-actions";
import { EndpointSummary } from "./endpoint-summary";
import type { LoadDelivery } from "./use-delivery-details";
import type { LoadOlder } from "./use-delivery-pages";

interface EndpointDetailProps {
  endpoint: WebhookEndpointRow;
  deliveries: WebhookDeliveryPage;
  events: WebhookEventOption[];
  impersonating: boolean;
  loadOlder: LoadOlder;
  loadDelivery: LoadDelivery;
}

export function EndpointDetail({
  endpoint,
  deliveries,
  events,
  impersonating,
  loadOlder,
  loadDelivery,
}: EndpointDetailProps) {
  const t = useTranslations("webhooks");

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <Link
          href="/webhooks"
          className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("title")}
        </Link>
        <PageHeader
          title={<span className="wrap-anywhere">{endpoint.description}</span>}
        />
        <EndpointActions
          endpoint={endpoint}
          events={events}
          impersonating={impersonating}
        />
        {impersonating && (
          <p className="text-sm text-muted-foreground">{t("rotate-blocked")}</p>
        )}
      </div>
      <EndpointSummary endpoint={endpoint} />
      <DeliveriesTable
        deliveries={deliveries}
        endpointEnabled={endpoint.enabled}
        loadOlder={loadOlder}
        loadDelivery={loadDelivery}
      />
    </div>
  );
}
