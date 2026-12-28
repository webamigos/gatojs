"use client";

import { useId, type ReactNode, type RefObject, type SubmitEvent } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormError, FormField, FormLabel } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { BusyButton } from "@/shared/components/busy-button";
import type { TransitionView } from "../contracts/status-view.types";
import {
  checkTransitionReason,
  REASON_MAX_LENGTH,
} from "../contracts/transition-reason";

interface TransitionReasonDialogProps {
  transition: TransitionView;
  title: string;
  recordLabel?: string;
  summary: ReactNode;
  open: boolean;
  busy: boolean;
  menuButton: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onConfirm: (reason: string | null) => Promise<void>;
}

export function TransitionReasonDialog({
  transition,
  title,
  recordLabel,
  summary,
  open,
  busy,
  menuButton,
  onClose,
  onConfirm,
}: TransitionReasonDialogProps) {
  const t = useTranslations("workflows");
  const te = useTranslations("core.errors");
  const fieldId = useId();
  const errorId = useId();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm({ defaultValues: { reason: "" } });
  const reasonLength = useWatch({ control, name: "reason" }).trim().length;
  const errorCode = errors.reason?.message;
  const rule = transition.reason ?? undefined;

  const messages = new Map([
    ["workflows.reason-required", t("errors.reason-required")],
    ["workflows.reason-too-long", t("errors.reason-too-long")],
  ]);

  async function submit({ reason: text }: { reason: string }): Promise<void> {
    const checked = checkTransitionReason(rule, text);
    if ("reason" in checked) {
      await onConfirm(checked.reason);
    }
  }

  function submitWhileOpen(event: SubmitEvent<HTMLFormElement>): void {
    if (open) {
      void handleSubmit(submit)(event);
    } else {
      event.preventDefault();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) {
          onClose();
        }
      }}
    >
      <DialogContent finalFocus={menuButton}>
        <form noValidate className="min-w-0" onSubmit={submitWhileOpen}>
          <DialogHeader>
            <DialogTitle className="pr-8 leading-snug wrap-anywhere">
              {title}
            </DialogTitle>
            {recordLabel && (
              <DialogDescription className="wrap-anywhere">
                {recordLabel}
              </DialogDescription>
            )}
          </DialogHeader>
          <div className="space-y-4 py-4">
            {summary && <div className="text-sm wrap-anywhere">{summary}</div>}
            {transition.reason !== null && (
              <FormField>
                <FormLabel
                  htmlFor={fieldId}
                  required={transition.reason === "required"}
                >
                  {t("reason-label")}
                </FormLabel>
                <Textarea
                  id={fieldId}
                  className="max-h-60 wrap-anywhere"
                  aria-required={transition.reason === "required"}
                  aria-invalid={errorCode !== undefined}
                  aria-describedby={errorCode && errorId}
                  {...register("reason", {
                    validate: (text) => {
                      const checked = checkTransitionReason(rule, text);
                      return "code" in checked ? checked.code : true;
                    },
                  })}
                />
                <div className="flex justify-between gap-2">
                  <FormError id={errorId}>
                    {errorCode &&
                      (messages.get(errorCode) ?? te("invalid-input"))}
                  </FormError>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {reasonLength}/{REASON_MAX_LENGTH}
                  </span>
                </div>
              </FormField>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={busy}
            >
              {t("go-back")}
            </Button>
            <BusyButton
              type="submit"
              variant={transition.destructive ? "destructive" : "default"}
              busy={busy}
              className="h-auto min-h-8 min-w-0 shrink py-1 whitespace-normal wrap-anywhere"
            >
              {transition.label}
            </BusyButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
