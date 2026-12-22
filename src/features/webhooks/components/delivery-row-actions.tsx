"use client";

import { createContext, use } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { WebhookDeliveryRow } from "../contracts/webhook.types";
import { BusyButton } from "./busy-button";
import { canResend } from "./use-resend";

interface DeliveryRowHandlers {
  resendDisabled: boolean;
  onResend: (deliveryId: string) => void;
  onDetails: (delivery: WebhookDeliveryRow) => void;
}

// WHY: handlers inside the column definitions would rebuild the columns on every render, which
// remounts the buttons and loses the focus a closed dialog returns to them.
export const DeliveryRowHandlersContext = createContext<DeliveryRowHandlers>({
  resendDisabled: true,
  onResend: () => undefined,
  onDetails: () => undefined,
});

interface DeliveryRowProps {
  delivery: WebhookDeliveryRow;
}

export function eventButtonId(deliveryId: string): string {
  return `webhook-delivery-${deliveryId}`;
}

export function DeliveryEventButton({ delivery }: DeliveryRowProps) {
  const { onDetails } = use(DeliveryRowHandlersContext);

  return (
    <Button
      id={eventButtonId(delivery.id)}
      variant="link"
      size="sm"
      className="px-0 font-mono text-xs font-normal text-foreground underline decoration-muted-foreground/50"
      onClick={() => onDetails(delivery)}
    >
      {delivery.type}
    </Button>
  );
}

export function DeliveryRowActions({ delivery }: DeliveryRowProps) {
  const t = useTranslations("webhooks");
  const { resendDisabled, onResend, onDetails } = use(
    DeliveryRowHandlersContext,
  );

  return (
    <div className="flex justify-end gap-1">
      {canResend(delivery) && (
        <BusyButton
          variant="outline"
          size="sm"
          disabled={resendDisabled}
          onClick={() => onResend(delivery.id)}
        >
          {t("resend")}
        </BusyButton>
      )}
      <Button variant="ghost" size="sm" onClick={() => onDetails(delivery)}>
        {t("details")}
      </Button>
    </div>
  );
}
