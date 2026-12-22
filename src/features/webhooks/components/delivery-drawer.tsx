"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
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
import type {
  WebhookDeliveryDetails,
  WebhookDeliveryRow,
} from "../contracts/webhook.types";
import { DeliveryAttempts } from "./delivery-attempts";
import { DIMMED_BY_NESTED_DIALOG } from "./nested-dialog";
import { DeliveryStatusBadge } from "./status-badges";
import { canResend, useResend } from "./use-resend";

const DRAWER =
  "top-0 right-0 left-auto flex h-dvh translate-x-0 translate-y-0 flex-col rounded-none sm:max-w-md";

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

function ResendFooter({ deliveryId }: { deliveryId: string }) {
  const t = useTranslations("webhooks");
  const { resend, busy, dialog } = useResend();
  return (
    <>
      <DialogFooter className="rounded-none">
        <Button disabled={busy} onClick={() => resend(deliveryId)}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {t("resend")}
        </Button>
      </DialogFooter>
      {dialog}
    </>
  );
}

interface DeliveryDrawerProps {
  open: boolean;
  delivery: WebhookDeliveryRow | null;
  details: WebhookDeliveryDetails | null;
  onClose: () => void;
}

export function DeliveryDrawer({
  open,
  delivery,
  details,
  onClose,
}: DeliveryDrawerProps) {
  const t = useTranslations("webhooks");
  const shown = details ?? delivery;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={cn(DRAWER, DIMMED_BY_NESTED_DIALOG)}>
        <DialogHeader className="pr-8">
          <DialogTitle>{t("delivery-title")}</DialogTitle>
          {shown !== null && (
            <DialogDescription className="font-mono text-xs wrap-anywhere">
              {shown.type}
            </DialogDescription>
          )}
          {shown !== null && <DeliveryStatusBadge status={shown.status} />}
        </DialogHeader>
        <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 pb-1">
          {details === null ? (
            <LoadingAttempts />
          ) : (
            <DeliveryAttempts delivery={details} />
          )}
        </div>
        {shown !== null && canResend(shown) && (
          <ResendFooter deliveryId={shown.id} />
        )}
      </DialogContent>
    </Dialog>
  );
}
