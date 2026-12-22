"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { TEST_MESSAGE_TYPE } from "../contracts/test-message";
import { resendWebhookDelivery } from "../services/commands/delivery-commands";
import { useWebhookAction } from "./use-webhook-action";

export function canResend({ type }: { type: string }): boolean {
  return type !== TEST_MESSAGE_TYPE;
}

export function useResend() {
  const t = useTranslations("webhooks");
  const { execute, busy, dialog } = useWebhookAction();
  const [startedId, setStartedId] = useState<string | null>(null);

  function resend(deliveryId: string) {
    setStartedId(deliveryId);
    return execute(
      resendWebhookDelivery,
      { deliveryId },
      { onSuccess: () => toast.success(t("resend-queued")) },
    );
  }

  return { resend, resendingId: busy ? startedId : null, dialog };
}
