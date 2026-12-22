"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { DataTable } from "@/components/ui/data-table";
import type { WebhookDeliveryPage } from "../contracts/webhook.types";
import { BusyButton } from "./busy-button";
import { buildDeliveryColumns } from "./delivery-columns";
import { DeliveryDrawer } from "./delivery-drawer";
import {
  DeliveryRowHandlersContext,
  eventButtonId,
} from "./delivery-row-actions";
import { useDeliveryDetails, type LoadDelivery } from "./use-delivery-details";
import { useDeliveryPages, type LoadOlder } from "./use-delivery-pages";
import { useResend } from "./use-resend";

interface DeliveriesTableProps {
  deliveries: WebhookDeliveryPage;
  endpointEnabled: boolean;
  loadOlder: LoadOlder;
  loadDelivery: LoadDelivery;
}

export function DeliveriesTable({
  deliveries,
  endpointEnabled,
  loadOlder,
  loadDelivery,
}: DeliveriesTableProps) {
  const t = useTranslations("webhooks");
  const headingId = useId();
  const pages = useDeliveryPages(deliveries, loadOlder);
  const { nextCursor } = pages;
  const { show, close, ...opened } = useDeliveryDetails(loadDelivery);
  const { resend, busy, dialog } = useResend();
  const columns = useMemo(() => buildDeliveryColumns(t), [t]);
  const loadButton = useRef<HTMLButtonElement>(null);
  const [rowToFocus, setRowToFocus] = useState<{ id: string } | null>(null);

  useEffect(() => {
    if (rowToFocus !== null) {
      document.getElementById(eventButtonId(rowToFocus.id))?.focus();
    }
  }, [rowToFocus]);

  function moveFocusFromLoadButton(id: string | undefined) {
    if (id !== undefined && document.activeElement === loadButton.current) {
      setRowToFocus({ id });
    }
  }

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
          value={{
            resendDisabled: busy || !endpointEnabled,
            onResend: resend,
            onDetails: show,
          }}
        >
          <DataTable
            columns={columns}
            data={pages.items}
            getRowId={({ id }) => id}
            enableSorting={false}
          />
        </DeliveryRowHandlersContext>
      )}
      {nextCursor !== null && (
        <div className="flex justify-center">
          <BusyButton
            ref={loadButton}
            variant="outline"
            busy={pages.loading}
            onClick={() => pages.loadNext(nextCursor, moveFocusFromLoadButton)}
          >
            {t("load-older")}
          </BusyButton>
        </div>
      )}
      <DeliveryDrawer
        {...opened}
        endpointEnabled={endpointEnabled}
        onClose={close}
      />
      {dialog}
    </section>
  );
}
