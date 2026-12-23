"use client";

import { createContext, use } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { BusyButton } from "@/shared/components/busy-button";
import type { WebhookDeliveryRow } from "../contracts/webhook.types";
import { canResend } from "./use-resend";

interface DeliveryRowHandlers {
  endpointEnabled: boolean;
  resendingId: string | null;
  onResend: (deliveryId: string) => void;
  onDetails: (delivery: WebhookDeliveryRow) => void;
}

// WHY: the table cells are fixed functions, so that a render never remounts the buttons and
// loses their focus; the handlers reach them through a context.
export const DeliveryRowHandlersContext = createContext<DeliveryRowHandlers>({
  endpointEnabled: false,
  resendingId: null,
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
  const { endpointEnabled, resendingId, onResend, onDetails } = use(
    DeliveryRowHandlersContext,
  );

  return (
    <div className="flex justify-end gap-1">
      {canResend(delivery) && (
        <BusyButton
          variant="outline"
          size="sm"
          busy={resendingId === delivery.id}
          disabled={resendingId !== null || !endpointEnabled}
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
