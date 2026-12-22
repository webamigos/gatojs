"use client";

import { useTranslations } from "next-intl";
import type { WebhookEventOption } from "../contracts/webhook.types";
import { createWebhookEndpoint } from "../services/commands/endpoint-commands";
import { EndpointForm } from "./endpoint-form";
import { EndpointFormDialog } from "./endpoint-form-dialog";
import { EMPTY_ENDPOINT, newEndpointInput } from "./endpoint-form-values";
import { useWebhookAction } from "./use-webhook-action";

interface CreateEndpointDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  events: WebhookEventOption[];
  onCreated: (secret: string | null) => void;
}

export function CreateEndpointDialog({
  open,
  onOpenChange,
  events,
  onCreated,
}: CreateEndpointDialogProps) {
  const t = useTranslations("webhooks");
  const tc = useTranslations("common");
  const action = useWebhookAction();

  return (
    <EndpointFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("add")}
      locked={action.busy}
    >
      <EndpointForm
        initial={EMPTY_ENDPOINT}
        events={events}
        submitLabel={tc("add")}
        action={action}
        command={createWebhookEndpoint}
        toInput={newEndpointInput}
        onSuccess={(data) => {
          onOpenChange(false);
          onCreated(data?.secret ?? null);
        }}
      />
    </EndpointFormDialog>
  );
}
