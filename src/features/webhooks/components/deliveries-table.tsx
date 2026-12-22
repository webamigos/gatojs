"use client";

import { useId, useMemo } from "react";
import { Loader2, Send } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import type { WebhookDeliveryPage } from "../contracts/webhook.types";
import { buildDeliveryColumns } from "./delivery-columns";
import { DeliveryDrawer } from "./delivery-drawer";
import { DeliveryRowHandlersContext } from "./delivery-row-actions";
import { useDeliveryDetails, type LoadDelivery } from "./use-delivery-details";
import { useDeliveryPages, type LoadOlder } from "./use-delivery-pages";
import { useResend } from "./use-resend";

interface DeliveriesTableProps {
  deliveries: WebhookDeliveryPage;
  loadOlder: LoadOlder;
  loadDelivery: LoadDelivery;
}

export function DeliveriesTable({
  deliveries,
  loadOlder,
  loadDelivery,
}: DeliveriesTableProps) {
  const t = useTranslations("webhooks");
  const locale = useLocale();
  const timeZone = useTimezone();
  const headingId = useId();
  const pages = useDeliveryPages(deliveries, loadOlder);
  const { nextCursor } = pages;
  const { show, close, ...opened } = useDeliveryDetails(loadDelivery);
  const { resend, busy, dialog } = useResend();
  const columns = useMemo(
    () => buildDeliveryColumns({ t, locale, timeZone }),
    [t, locale, timeZone],
  );

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-lg font-semibold tracking-tight">
        {t("deliveries-title")}
      </h2>
      {pages.items.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          <Send className="mx-auto mb-2 h-8 w-8" aria-hidden="true" />
          {t("deliveries-empty")}
        </div>
      ) : (
        <DeliveryRowHandlersContext
          value={{ busy, onResend: resend, onDetails: show }}
        >
          <DataTable
            columns={columns}
            data={pages.items}
            enableSorting={false}
          />
        </DeliveryRowHandlersContext>
      )}
      {nextCursor !== null && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            disabled={pages.loading}
            onClick={() => pages.loadNext(nextCursor)}
          >
            {pages.loading && (
              <Loader2 className="animate-spin" aria-hidden="true" />
            )}
            {t("load-older")}
          </Button>
        </div>
      )}
      <DeliveryDrawer {...opened} onClose={close} />
      {dialog}
    </section>
  );
}
