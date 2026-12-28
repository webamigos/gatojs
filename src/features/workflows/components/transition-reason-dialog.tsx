"use client";

import { useId, type ReactNode, type RefObject, type SubmitEvent } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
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
import {
  REASON_MAX_LENGTH,
  reasonSchema,
  requiredReasonSchema,
} from "../contracts/transition.schemas";
import type { TransitionView } from "../contracts/status-view.types";

const optionalReasonForm = z.object({ reason: reasonSchema });
const requiredReasonForm = z.object({ reason: requiredReasonSchema });

interface TransitionReasonDialogProps {
  transition: TransitionView;
  title: string;
  recordLabel?: string;
  summary: ReactNode;
  open: boolean;
  busy: boolean;
  menuButton: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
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
  const fieldId = useId();
  const errorId = useId();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(
      transition.reason === "required"
        ? requiredReasonForm
        : optionalReasonForm,
    ),
    defaultValues: { reason: "" },
  });
  const reasonLength = useWatch({ control, name: "reason" }).length;
  const reasonError = errors.reason;

  function submitWhileOpen(event: SubmitEvent<HTMLFormElement>): void {
    if (open) {
      void handleSubmit(({ reason }) => onConfirm(reason))(event);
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
                  aria-invalid={reasonError !== undefined}
                  aria-describedby={reasonError && errorId}
                  {...register("reason")}
                />
                <div className="flex justify-between gap-2">
                  <FormError id={errorId}>
                    {reasonError &&
                      t(
                        reasonError.type === "too_big"
                          ? "errors.reason-too-long"
                          : "errors.reason-required",
                      )}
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
