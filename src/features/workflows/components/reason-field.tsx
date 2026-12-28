"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { useWatch } from "react-hook-form";
import { FormError, FormField, FormLabel } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import type { TransitionView } from "../contracts/status-view.types";
import {
  checkTransitionReason,
  REASON_MAX_LENGTH,
} from "../contracts/transition-reason";
import type { AnswerForm } from "./transition-fields";

interface ReasonFieldProps extends AnswerForm {
  rule: NonNullable<TransitionView["reason"]>;
  errorCode: string | undefined;
  readOnly: boolean;
}

// WHY: the focus goes to the first wrong field in the order in which the fields are registered,
// so the reason is registered in its own component, after the fields above it.
export function ReasonField({
  rule,
  errorCode,
  readOnly,
  register,
  control,
}: ReasonFieldProps) {
  const t = useTranslations("workflows");
  const te = useTranslations("core.errors");
  const fieldId = useId();
  const errorId = useId();
  const reasonLength = useWatch({ control, name: "reason" }).trim().length;

  const messages = new Map([
    ["workflows.reason-required", t("errors.reason-required")],
    ["workflows.reason-too-long", t("errors.reason-too-long")],
  ]);

  return (
    <FormField>
      <FormLabel htmlFor={fieldId} required={rule === "required"}>
        {t("reason-label")}
      </FormLabel>
      <Textarea
        id={fieldId}
        className="max-h-60 wrap-anywhere"
        readOnly={readOnly}
        aria-required={rule === "required"}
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
          {errorCode && (messages.get(errorCode) ?? te("invalid-input"))}
        </FormError>
        <span className="ml-auto text-xs text-muted-foreground">
          {reasonLength}/{REASON_MAX_LENGTH}
        </span>
      </div>
    </FormField>
  );
}
