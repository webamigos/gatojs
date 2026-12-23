"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import type {
  WebhookEndpointRow,
  WebhookEventOption,
} from "../contracts/webhook.types";
import { sendWebhookTest } from "../services/commands/delivery-commands";
import {
  deleteWebhookEndpoint,
  rotateWebhookSecret,
  setWebhookEndpointEnabled,
} from "../services/commands/endpoint-commands";
import { ConfirmActionDialog } from "./confirm-action-dialog";
import { EditEndpointDialog } from "./edit-endpoint-dialog";
import { SecretDialog } from "./secret-dialog";
import { useWebhookAction } from "./use-webhook-action";

type OpenDialog = "edit" | "rotate" | "delete";

interface EndpointActionsProps {
  endpoint: WebhookEndpointRow;
  events: WebhookEventOption[];
  impersonating: boolean;
}

export function EndpointActions({
  endpoint,
  events,
  impersonating,
}: EndpointActionsProps) {
  const { id, enabled } = endpoint;
  const t = useTranslations("webhooks");
  const tc = useTranslations("common");
  const router = useRouter();
  const test = useWebhookAction();
  const toggle = useWebhookAction();
  const rotateButton = useRef<HTMLButtonElement>(null);
  const [openDialog, setOpenDialog] = useState<OpenDialog | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const dialogState = (name: OpenDialog) => ({
    open: openDialog === name,
    onOpenChange: (open: boolean) => setOpenDialog(open ? name : null),
  });

  function sendTest() {
    return test.execute(
      sendWebhookTest,
      { id },
      { onSuccess: () => toast.success(t("test-queued")) },
    );
  }

  function toggleEnabled() {
    return toggle.execute(
      setWebhookEndpointEnabled,
      { id, enabled: !enabled },
      { onSuccess: () => toast.success(t(enabled ? "disabled" : "enabled")) },
    );
  }

  function leaveDeletedEndpoint() {
    toast.success(t("deleted"));
    router.replace("/webhooks");
  }

  return (
    <div className="flex flex-wrap gap-2">
      <BusyButton
        variant="outline"
        busy={test.busy}
        disabled={toggle.busy || !enabled}
        onClick={sendTest}
      >
        {t("send-test")}
      </BusyButton>
      <Button variant="outline" onClick={() => setOpenDialog("edit")}>
        {tc("edit")}
      </Button>
      <BusyButton
        variant="outline"
        busy={toggle.busy}
        disabled={test.busy}
        onClick={toggleEnabled}
      >
        {t(enabled ? "disable" : "enable")}
      </BusyButton>
      <Button
        ref={rotateButton}
        variant="outline"
        disabled={impersonating}
        onClick={() => setOpenDialog("rotate")}
      >
        {t("rotate-secret")}
      </Button>
      <Button variant="destructive" onClick={() => setOpenDialog("delete")}>
        {t("delete")}
      </Button>

      <EditEndpointDialog
        {...dialogState("edit")}
        endpoint={endpoint}
        events={events}
        impersonating={impersonating}
      />
      <ConfirmActionDialog
        {...dialogState("rotate")}
        title={t("rotate-secret")}
        question={t("rotate-note")}
        command={rotateWebhookSecret}
        input={{ id }}
        onSuccess={(data) => setSecret(data?.secret ?? null)}
      />
      <ConfirmActionDialog
        {...dialogState("delete")}
        title={t("delete")}
        question={t("delete-confirm")}
        variant="destructive"
        command={deleteWebhookEndpoint}
        input={{ id }}
        onSuccess={leaveDeletedEndpoint}
      />
      <SecretDialog
        secret={secret}
        onClose={() => setSecret(null)}
        returnFocusTo={rotateButton}
      />
      {test.dialog}
      {toggle.dialog}
    </div>
  );
}
