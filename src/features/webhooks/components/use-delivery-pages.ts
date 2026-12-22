"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { WebhookDeliveryPage } from "../contracts/webhook.types";
import { mergeDeliveries } from "./merge-deliveries";

export type LoadOlder = (cursor: string) => Promise<WebhookDeliveryPage>;

export function useDeliveryPages(
  newest: WebhookDeliveryPage,
  loadOlder: LoadOlder,
) {
  const te = useTranslations("errors");
  const [loaded, setLoaded] = useState<WebhookDeliveryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const { items, nextCursor } = mergeDeliveries(newest, loaded);

  async function loadNext(cursor: string) {
    setLoading(true);
    try {
      const older = await loadOlder(cursor);
      setLoaded({
        items: [...items, ...older.items],
        nextCursor: older.nextCursor,
      });
    } catch {
      toast.error(te("connection"));
    } finally {
      setLoading(false);
    }
  }

  return { items, nextCursor, loading, loadNext };
}
