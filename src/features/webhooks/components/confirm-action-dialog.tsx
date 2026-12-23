"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BusyButton } from "@/shared/components/busy-button";
import { DIMMED_BY_NESTED_DIALOG } from "./nested-dialog";
import { useWebhookAction, type WebhookCommand } from "./use-webhook-action";

interface ConfirmActionDialogProps<TInput, TData> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  question: string;
  variant?: "default" | "destructive";
  command: WebhookCommand<TInput, TData>;
  input: TInput;
  onSuccess: (data: TData | undefined) => void;
}

export function ConfirmActionDialog<TInput, TData>({
  open,
  onOpenChange,
  title,
  question,
  variant = "default",
  command,
  input,
  onSuccess,
}: ConfirmActionDialogProps<TInput, TData>) {
  const tc = useTranslations("common");
  const { execute, refusalMessage, busy, dialog } = useWebhookAction();
  const [refusal, setRefusal] = useState<string | null>(null);

  function changeOpen(next: boolean) {
    if (busy) {
      return;
    }
    setRefusal(null);
    onOpenChange(next);
  }

  function confirm() {
    setRefusal(null);
    return execute(command, input, {
      onSuccess: (data) => {
        onOpenChange(false);
        onSuccess(data);
      },
      onRefused: (result) => setRefusal(refusalMessage(result)),
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={changeOpen}>
      <AlertDialogContent className={DIMMED_BY_NESTED_DIALOG}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{question}</AlertDialogDescription>
        </AlertDialogHeader>
        {refusal !== null && (
          <p role="alert" className="text-sm text-destructive">
            {refusal}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{tc("cancel")}</AlertDialogCancel>
          <BusyButton variant={variant} busy={busy} onClick={confirm}>
            {title}
          </BusyButton>
        </AlertDialogFooter>
        {dialog}
      </AlertDialogContent>
    </AlertDialog>
  );
}
