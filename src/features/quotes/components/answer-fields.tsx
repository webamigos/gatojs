"use client";

import { useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { AnswerKind } from "../contracts/answer.types";
import { LabelledField } from "./labelled-field";

export interface AnswerTexts {
  firstName: string;
  lastName: string;
  comment: string;
}

interface AnswerFieldsProps {
  values: AnswerTexts;
  onChange: (changed: Partial<AnswerTexts>) => void;
  wrong: ReadonlySet<string>;
  isBusy: boolean;
}

interface AnswerChoiceProps {
  legend: string;
  labels: Record<AnswerKind, string>;
  value: AnswerKind | null;
  onChange: (answer: AnswerKind) => void;
  isBusy: boolean;
}

export function AnswerChoice({
  legend,
  labels,
  value,
  onChange,
  isBusy,
}: AnswerChoiceProps): ReactNode {
  const id = useId();
  return (
    <RadioGroup
      aria-label={legend}
      value={value}
      onValueChange={(answer: AnswerKind) => onChange(answer)}
      readOnly={isBusy}
    >
      {(["accepted", "rejected"] as const).map((answer) => (
        <div key={answer} className="flex items-center gap-2">
          <RadioGroupItem id={`${id}-${answer}`} value={answer} />
          <Label htmlFor={`${id}-${answer}`}>{labels[answer]}</Label>
        </div>
      ))}
    </RadioGroup>
  );
}

export function NameFields({
  values,
  onChange,
  wrong,
  isBusy,
}: AnswerFieldsProps) {
  const t = useTranslations("quotes");
  const fields = [
    { name: "firstName", label: t("field-first-name"), hint: "given-name" },
    { name: "lastName", label: t("field-last-name"), hint: "family-name" },
  ] as const;
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      {fields.map(({ name, label, hint }) => (
        <LabelledField
          key={name}
          label={label}
          required
          problem={wrong.has(name) ? t("invalid-answer-name") : undefined}
        >
          {(attributes) => (
            <Input
              {...attributes}
              autoComplete={hint}
              value={values[name]}
              onChange={({ target }) => onChange({ [name]: target.value })}
              readOnly={isBusy}
            />
          )}
        </LabelledField>
      ))}
    </div>
  );
}

export function CommentField({
  values,
  onChange,
  wrong,
  isBusy,
  hint,
}: AnswerFieldsProps & { hint?: string }) {
  const t = useTranslations("quotes");
  return (
    <LabelledField
      label={t("field-comment")}
      hint={hint}
      problem={wrong.has("comment") ? t("invalid-comment") : undefined}
    >
      {(attributes) => (
        <Textarea
          {...attributes}
          rows={4}
          value={values.comment}
          onChange={({ target }) => onChange({ comment: target.value })}
          readOnly={isBusy}
        />
      )}
    </LabelledField>
  );
}
