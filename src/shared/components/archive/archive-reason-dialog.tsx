"use client";

import { useId, type RefObject, type SubmitEvent } from "react";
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
import {
  ARCHIVE_REASON_MAX_LENGTH,
  checkArchiveReason,
  isStorableReason,
  type ArchiveReasonRule,
  type CheckedArchiveReason,
} from "@/shared/lib/archive/archive-reason";
import { belongsToDoubleClick } from "@/shared/utils/double-click";

interface ArchiveReasonDialogProps {
  rule: ArchiveReasonRule;
  description: string;
  open: boolean;
  busy: boolean;
  archiveButton: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onConfirm: (reason: string | null) => Promise<void>;
}

const INVALID_INPUT = "core.invalid-input";

function checkText(
  rule: ArchiveReasonRule,
  text: string,
): CheckedArchiveReason {
  return isStorableReason(text)
    ? checkArchiveReason(rule, text)
    : { code: INVALID_INPUT };
}

export function ArchiveReasonDialog({
  rule,
  description,
  open,
  busy,
  archiveButton,
  onClose,
  onConfirm,
}: ArchiveReasonDialogProps) {
  const t = useTranslations("archive");
  const tc = useTranslations("common");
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

  const messages = new Map([
    ["core.archive-reason-required", te("archive-reason-required")],
    ["core.archive-reason-too-long", te("archive-reason-too-long")],
  ]);

  async function submit({ reason: text }: { reason: string }): Promise<void> {
    const checked = checkText(rule, text);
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
    // WHY: the second click of a double click on the button that opens this dialog lands outside it.
    <Dialog
      disablePointerDismissal
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) {
          onClose();
        }
      }}
    >
      <DialogContent finalFocus={archiveButton}>
        <form noValidate className="min-w-0" onSubmit={submitWhileOpen}>
          <DialogHeader>
            <DialogTitle className="pr-8 leading-snug">
              {t("confirm-title")}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {description}
            </DialogDescription>
          </DialogHeader>
          <FormField className="py-4">
            <FormLabel htmlFor={fieldId} required={rule === "required"}>
              {t("reason-label")}
            </FormLabel>
            <Textarea
              id={fieldId}
              className="max-h-60 wrap-anywhere"
              aria-required={rule === "required"}
              aria-invalid={errorCode !== undefined}
              aria-describedby={errorCode && errorId}
              {...register("reason", {
                validate: (text) => {
                  const checked = checkText(rule, text);
                  return "code" in checked ? checked.code : true;
                },
              })}
            />
            <div className="flex justify-between gap-2">
              <FormError id={errorId}>
                {errorCode && (messages.get(errorCode) ?? te("invalid-input"))}
              </FormError>
              <span className="ml-auto text-xs text-muted-foreground">
                {reasonLength}/{ARCHIVE_REASON_MAX_LENGTH}
              </span>
            </div>
          </FormField>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={busy}
            >
              {tc("cancel")}
            </Button>
            <BusyButton
              type="submit"
              busy={busy}
              onClick={(event) => {
                if (belongsToDoubleClick(event)) {
                  event.preventDefault();
                }
              }}
            >
              {t("archive")}
            </BusyButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
