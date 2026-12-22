"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type {
  WebhookDeliveryRow,
  WebhookEndpointRow,
} from "../contracts/webhook.types";
import { deliveryStatusLabel, endpointStatusLabel } from "./webhook-labels";

export function EndpointStatusBadge({
  endpoint,
}: {
  endpoint: Pick<WebhookEndpointRow, "enabled" | "disabledReason">;
}) {
  const t = useTranslations("webhooks");
  const { labelKey, variant } = endpointStatusLabel(endpoint);
  return (
    <Badge
      variant={variant}
      className="h-auto min-h-5 max-w-full shrink rounded-xl text-left whitespace-normal"
    >
      {t(labelKey)}
    </Badge>
  );
}

export function DeliveryStatusBadge({
  status,
}: Pick<WebhookDeliveryRow, "status">) {
  const t = useTranslations("webhooks");
  const { labelKey, variant } = deliveryStatusLabel(status);
  return <Badge variant={variant}>{t(labelKey)}</Badge>;
}
