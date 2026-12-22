"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
  const { execute, busy, dialog } = useWebhookAction();

  function confirm() {
    return execute(command, input, {
      onSuccess: (data) => {
        onOpenChange(false);
        onSuccess(data);
      },
    });
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
    >
      <AlertDialogContent className={DIMMED_BY_NESTED_DIALOG}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{question}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant={variant}
            disabled={busy}
            onClick={confirm}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {title}
          </AlertDialogAction>
        </AlertDialogFooter>
        {dialog}
      </AlertDialogContent>
    </AlertDialog>
  );
}
