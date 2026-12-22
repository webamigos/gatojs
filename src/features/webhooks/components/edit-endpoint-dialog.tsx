"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type {
  WebhookEndpointRow,
  WebhookEventOption,
} from "../contracts/webhook.types";
import { updateWebhookEndpoint } from "../services/commands/endpoint-commands";
import { EndpointForm } from "./endpoint-form";
import { EndpointFormDialog } from "./endpoint-form-dialog";
import {
  editableValues,
  endpointChanges,
  removedEvents,
} from "./endpoint-form-values";

interface EditEndpointDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  endpoint: WebhookEndpointRow;
  events: WebhookEventOption[];
  impersonating: boolean;
}

export function EditEndpointDialog({
  open,
  onOpenChange,
  endpoint,
  events,
  impersonating,
}: EditEndpointDialogProps) {
  const t = useTranslations("webhooks");
  const tc = useTranslations("common");
  const saved = editableValues(endpoint, events);

  return (
    <EndpointFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("edit-title")}
    >
      <EndpointForm
        initial={saved}
        events={events}
        unavailableEvents={removedEvents(endpoint, events)}
        urlLocked={impersonating}
        submitLabel={tc("save")}
        command={updateWebhookEndpoint}
        toInput={(values) => endpointChanges(endpoint.id, saved, values)}
        onSuccess={() => {
          onOpenChange(false);
          toast.success(t("saved"));
        }}
      />
    </EndpointFormDialog>
  );
}
