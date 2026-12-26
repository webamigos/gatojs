"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/shared/lib/utils";
import { BusyButton } from "@/shared/components/busy-button";
import type {
  WebhookDeliveryDetails,
  WebhookDeliveryRow,
} from "../contracts/webhook.types";
import { DeliveryAttempts } from "./delivery-attempts";
import { DIMMED_BY_NESTED_DIALOG } from "./nested-dialog";
import { DeliveryStatusBadge } from "./status-badges";
import { canResend, useResend } from "./use-resend";

const DRAWER =
  "top-0 right-0 left-auto flex h-dvh max-h-none translate-x-0 translate-y-0 flex-col rounded-none sm:max-w-md";

function LoadingAttempts() {
  const tc = useTranslations("common");
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">{tc("loading")}</span>
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

function ResendFooter({
  deliveryId,
  endpointEnabled,
}: {
  deliveryId: string;
  endpointEnabled: boolean;
}) {
  const t = useTranslations("webhooks");
  const { resend, resendingId, dialog } = useResend();
  return (
    <>
      <DialogFooter className="rounded-none">
        <BusyButton
          busy={resendingId !== null}
          disabled={!endpointEnabled}
          onClick={() => resend(deliveryId)}
        >
          {t("resend")}
        </BusyButton>
      </DialogFooter>
      {dialog}
    </>
  );
}

interface DeliveryDrawerProps {
  open: boolean;
  delivery: WebhookDeliveryRow | null;
  details: WebhookDeliveryDetails | null;
  endpointEnabled: boolean;
  onClose: () => void;
}

export function DeliveryDrawer({
  open,
  delivery,
  details,
  endpointEnabled,
  onClose,
}: DeliveryDrawerProps) {
  const t = useTranslations("webhooks");
  const popup = useRef<HTMLDivElement>(null);
  const shown = details ?? delivery;

  function closeButton() {
    return popup.current?.querySelector<HTMLElement>(
      '[data-slot="dialog-close"]',
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        ref={popup}
        initialFocus={closeButton}
        className={cn(DRAWER, DIMMED_BY_NESTED_DIALOG)}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>{t("delivery-title")}</DialogTitle>
          {shown !== null && (
            <DialogDescription className="font-mono text-xs wrap-anywhere">
              {shown.type}
            </DialogDescription>
          )}
          {shown !== null && <DeliveryStatusBadge status={shown.status} />}
        </DialogHeader>
        <div className="-mx-4 -mb-4 min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          {details === null ? (
            <LoadingAttempts />
          ) : (
            <DeliveryAttempts delivery={details} />
          )}
        </div>
        {shown !== null && canResend(shown) && (
          <ResendFooter
            deliveryId={shown.id}
            endpointEnabled={endpointEnabled}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
