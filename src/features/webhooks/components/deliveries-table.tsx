"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { BusyButton } from "@/shared/components/busy-button";
import {
  useLogPages,
  type LoadOlder,
} from "@/shared/components/log-pages/use-log-pages";
import type {
  WebhookDeliveryPage,
  WebhookDeliveryRow,
} from "../contracts/webhook.types";
import { buildDeliveryColumns } from "./delivery-columns";
import { DeliveryDrawer } from "./delivery-drawer";
import {
  DeliveryRowHandlersContext,
  eventButtonId,
} from "./delivery-row-actions";
import { useDeliveryDetails, type LoadDelivery } from "./use-delivery-details";
import { useResend } from "./use-resend";

interface DeliveriesTableProps {
  deliveries: WebhookDeliveryPage;
  endpointEnabled: boolean;
  loadOlder: LoadOlder<WebhookDeliveryRow>;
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
  const pages = useLogPages(deliveries, loadOlder);
  const { nextCursor } = pages;
  const { show, close, ...opened } = useDeliveryDetails(loadDelivery);
  const { resend, resendingId, dialog } = useResend();
  const loadButton = useRef<HTMLButtonElement>(null);
  const [columnVisibility, setColumnVisibility] = useColumnVisibility();
  const columns = buildDeliveryColumns(t);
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-lg font-semibold tracking-tight">
          {t("deliveries-title")}
        </h2>
        {pages.items.length > 0 && (
          <DataTableColumnVisibility
            columns={columns}
            visibility={columnVisibility}
            onVisibilityChange={setColumnVisibility}
          />
        )}
      </div>
      {pages.items.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          <Send className="mx-auto mb-2 h-8 w-8" aria-hidden="true" />
          {t("deliveries-empty")}
        </div>
      ) : (
        <DeliveryRowHandlersContext
          value={{
            endpointEnabled,
            resendingId,
            onResend: resend,
            onDetails: show,
          }}
        >
          <Card className="py-0">
            <CardContent className="p-0">
              <DataTable
                columns={columns}
                data={pages.items}
                getRowId={({ id }) => id}
                enableSorting={false}
                columnVisibility={columnVisibility}
                onColumnVisibilityChange={setColumnVisibility}
              />
            </CardContent>
          </Card>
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
