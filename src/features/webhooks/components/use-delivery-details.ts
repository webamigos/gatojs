"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type {
  WebhookDeliveryDetails,
  WebhookDeliveryRow,
} from "../contracts/webhook.types";

export type LoadDelivery = (
  deliveryId: string,
) => Promise<WebhookDeliveryDetails | null>;

export function useDeliveryDetails(loadDelivery: LoadDelivery) {
  const t = useTranslations("webhooks");
  const te = useTranslations("errors");
  const latestRequest = useRef(0);
  const [open, setOpen] = useState(false);
  const [delivery, setDelivery] = useState<WebhookDeliveryRow | null>(null);
  const [details, setDetails] = useState<WebhookDeliveryDetails | null>(null);

  function close() {
    latestRequest.current += 1;
    setOpen(false);
  }

  function closeWithError(message: string) {
    close();
    toast.error(message);
  }

  async function show(row: WebhookDeliveryRow) {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const isLatest = () => latestRequest.current === request;
    setDelivery(row);
    setDetails(null);
    setOpen(true);
    try {
      const found = await loadDelivery(row.id);
      if (!isLatest()) {
        return;
      }
      if (found === null) {
        closeWithError(t("errors.delivery-not-found"));
        return;
      }
      setDetails(found);
    } catch {
      if (isLatest()) {
        closeWithError(te("connection"));
      }
    }
  }

  return { open, delivery, details, show, close };
}
