"use client";

import { createContext, use } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { WebhookDeliveryRow } from "../contracts/webhook.types";
import { canResend } from "./use-resend";

interface DeliveryRowHandlers {
  busy: boolean;
  onResend: (deliveryId: string) => void;
  onDetails: (delivery: WebhookDeliveryRow) => void;
}

// WHY: handlers inside the column definitions would rebuild the columns on every render, which
// remounts the buttons and loses the focus a closed dialog returns to them.
export const DeliveryRowHandlersContext = createContext<DeliveryRowHandlers>({
  busy: true,
  onResend: () => undefined,
  onDetails: () => undefined,
});

export function DeliveryRowActions({
  delivery,
}: {
  delivery: WebhookDeliveryRow;
}) {
  const t = useTranslations("webhooks");
  const { busy, onResend, onDetails } = use(DeliveryRowHandlersContext);

  return (
    <div className="flex justify-end gap-1">
      {canResend(delivery) && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => onResend(delivery.id)}
        >
          {t("resend")}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={() => onDetails(delivery)}>
        {t("details")}
      </Button>
    </div>
  );
}
