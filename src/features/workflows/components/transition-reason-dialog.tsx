"use client";

import {
  useState,
  type ReactNode,
  type RefObject,
  type SubmitEvent,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BusyButton } from "@/shared/components/busy-button";
import { belongsToDoubleClick } from "@/shared/utils/double-click";
import type { TransitionView } from "../contracts/status-view.types";
import { checkTransitionReason } from "../contracts/transition-reason";
import type { TransitionInput } from "../contracts/transition.schemas";
import { initialValue, sentValues, type FieldProblem } from "./field-values";
import { ReasonField } from "./reason-field";
import { TransitionFields, type TransitionAnswer } from "./transition-fields";
import type { TransitionForm } from "./transition-forms";

type ConfirmedAnswer = Pick<TransitionInput, "reason" | "values">;

interface TransitionReasonDialogProps {
  transition: TransitionView;
  title: string;
  recordLabel?: string;
  summary: ReactNode;
  form: TransitionForm | null;
  open: boolean;
  busy: boolean;
  menuButton: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onConfirm: (answer: ConfirmedAnswer) => Promise<void>;
}

export function TransitionReasonDialog({
  transition,
  title,
  recordLabel,
  summary,
  form: CustomForm,
  open,
  busy,
  menuButton,
  onClose,
  onConfirm,
}: TransitionReasonDialogProps) {
  const t = useTranslations("workflows");
  const locale = useLocale();
  const { fields = [] } = transition;
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<TransitionAnswer>({
    defaultValues: { reason: "", fields: fields.map(initialValue) },
  });
  const [customValues, setCustomValues] = useState<Record<string, unknown>>({});
  const rule = transition.reason ?? undefined;

  function valuesOf(answer: TransitionAnswer): ConfirmedAnswer {
    if (CustomForm !== null) {
      return { values: customValues };
    }
    return fields.length > 0
      ? { values: sentValues(fields, answer.fields, locale) }
      : {};
  }

  async function submit(answer: TransitionAnswer): Promise<void> {
    const checked = checkTransitionReason(rule, answer.reason);
    if ("reason" in checked) {
      const { reason } = checked;
      await onConfirm({
        ...(reason !== null && { reason }),
        ...valuesOf(answer),
      });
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
      disablePointerDismissal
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
            <TransitionFields
              fields={fields}
              problems={fields.map(
                (_field, index) =>
                  errors.fields?.[index]?.message as FieldProblem | undefined,
              )}
              readOnly={busy}
              register={register}
              control={control}
            />
            {CustomForm !== null && (
              <CustomForm
                values={customValues}
                onChange={setCustomValues}
                disabled={busy}
              />
            )}
            {rule !== undefined && (
              <ReasonField
                rule={rule}
                errorCode={errors.reason?.message}
                readOnly={busy}
                register={register}
                control={control}
              />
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
              onClick={(event) => {
                if (belongsToDoubleClick(event)) {
                  event.preventDefault();
                }
              }}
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
