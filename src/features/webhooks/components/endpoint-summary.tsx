"use client";

import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { formatDateTime } from "@/shared/lib/timezone";
import type { WebhookEndpointRow } from "../contracts/webhook.types";
import { LabeledValue } from "./labeled-value";
import { EndpointStatusBadge } from "./status-badges";

export function EndpointSummary({
  endpoint,
}: {
  endpoint: WebhookEndpointRow;
}) {
  const t = useTranslations("webhooks");
  const locale = useLocale();
  const timeZone = useTimezone();
  const { url, events, lastSuccessAt } = endpoint;

  return (
    <Card>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 sm:col-span-2">
            <LabeledValue label={t("field-url")}>
              <span className="font-mono text-xs">{url}</span>
            </LabeledValue>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <LabeledValue label={t("column-status")}>
              <EndpointStatusBadge endpoint={endpoint} />
            </LabeledValue>
          </div>
          <LabeledValue label={t("field-events")}>{events.length}</LabeledValue>
          <LabeledValue label={t("column-last-delivered")}>
            {lastSuccessAt
              ? formatDateTime(lastSuccessAt, { timeZone, locale })
              : t("never")}
          </LabeledValue>
        </dl>
      </CardContent>
    </Card>
  );
}
