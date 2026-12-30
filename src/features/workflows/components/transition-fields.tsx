"use client";

import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, type UseFormReturn } from "react-hook-form";
import { Checkbox } from "@/components/ui/checkbox";
import { FormError, FormField, FormLabel } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { DayField } from "@/shared/components/fields/day-field";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { calendarDayInTimeZone, typedDayExample } from "@/shared/lib/timezone";
import { cn } from "@/shared/lib/utils";
import type { TransitionFieldView } from "../contracts/status-view.types";
import {
  fieldProblem,
  type EnteredValue,
  type FieldProblem,
} from "./field-values";

export interface TransitionAnswer {
  reason: string;
  fields: EnteredValue[];
}

export type AnswerForm = Pick<
  UseFormReturn<TransitionAnswer>,
  "register" | "control"
>;

interface FieldProps extends AnswerForm {
  readOnly: boolean;
  field: TransitionFieldView;
  index: number;
  problem: FieldProblem | undefined;
}

interface ControlProps extends Omit<FieldProps, "problem"> {
  attributes: {
    id: string;
    "aria-required": boolean;
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
  };
}

const WRAPPING_CHOICE =
  "min-h-8 w-full py-1 whitespace-normal data-[size=default]:h-auto";

const WRAPPING_OPTION = "**:whitespace-normal **:wrap-anywhere";

function useFieldCheck(
  field: TransitionFieldView,
): (entered: EnteredValue) => FieldProblem | true {
  const locale = useLocale();
  return (entered) => fieldProblem(field, entered, locale) ?? true;
}

function TextControl({
  field,
  index,
  register,
  readOnly,
  attributes,
}: ControlProps) {
  const check = useFieldCheck(field);
  const input = register(`fields.${index}`, { validate: check });
  if (field.kind === "multiline") {
    return (
      <Textarea
        className="max-h-60 wrap-anywhere"
        readOnly={readOnly}
        {...attributes}
        {...input}
      />
    );
  }
  const hasNumberKeyboard = (field.min ?? -1) >= 0;
  return (
    <Input
      type="text"
      readOnly={readOnly}
      // WHY: the number keyboard of a phone has no minus.
      inputMode={hasNumberKeyboard ? "decimal" : undefined}
      autoComplete="off"
      {...attributes}
      {...input}
    />
  );
}

function DateControl({
  field,
  index,
  control,
  readOnly,
  attributes,
}: ControlProps) {
  const check = useFieldCheck(field);
  return (
    <Controller
      control={control}
      name={`fields.${index}`}
      rules={{ validate: check }}
      render={({ field: { value, onChange, onBlur, ref } }) => (
        <DayField
          ref={ref}
          value={typeof value === "string" ? value : ""}
          onChange={onChange}
          onBlur={onBlur}
          readOnly={readOnly}
          {...attributes}
        />
      )}
    />
  );
}

function ChoiceControl({
  field,
  index,
  control,
  readOnly,
  attributes,
}: ControlProps) {
  const t = useTranslations("workflows");
  const check = useFieldCheck(field);
  const { options = [], required } = field;
  return (
    <Controller
      control={control}
      name={`fields.${index}`}
      rules={{ validate: check }}
      render={({ field: { value, onChange, onBlur, ref } }) => {
        const chosen = options.find((option) => option.value === value);
        return (
          <Select
            value={typeof value === "string" ? value : null}
            readOnly={readOnly}
            onValueChange={onChange}
          >
            <SelectTrigger
              ref={ref}
              onBlur={onBlur}
              className={WRAPPING_CHOICE}
              {...attributes}
            >
              <span
                className={cn(
                  "min-w-0 text-left wrap-anywhere",
                  chosen === undefined && "text-muted-foreground",
                )}
              >
                {chosen?.label ?? t("field-choose")}
              </span>
            </SelectTrigger>
            <SelectContent>
              {!required && (
                <SelectItem value={null}>{t("field-choose")}</SelectItem>
              )}
              {options.map((option) => (
                <SelectItem
                  key={option.value}
                  value={option.value}
                  className={WRAPPING_OPTION}
                >
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      }}
    />
  );
}

function CheckboxField({ field, index, control, readOnly }: FieldProps) {
  const id = useId();
  return (
    <Controller
      control={control}
      name={`fields.${index}`}
      render={({ field: { value, onChange, onBlur, ref } }) => (
        <div className="flex items-start gap-2">
          <Checkbox
            id={id}
            ref={ref}
            checked={value === true}
            readOnly={readOnly}
            onCheckedChange={(checked) => onChange(checked)}
            onBlur={onBlur}
          />
          <FormLabel
            htmlFor={id}
            className="min-w-0 leading-snug wrap-anywhere"
          >
            {field.label}
          </FormLabel>
        </div>
      )}
    />
  );
}

const CONTROLS = {
  text: TextControl,
  multiline: TextControl,
  number: TextControl,
  date: DateControl,
  choice: ChoiceControl,
};

function DayExampleMessage() {
  const t = useTranslations("common");
  const locale = useLocale();
  const today = calendarDayInTimeZone(new Date(), useTimezone());
  return t("day-invalid", { example: typedDayExample(today, locale) });
}

function ProblemMessage({ problem }: { problem: FieldProblem }) {
  const t = useTranslations("workflows");
  return problem === "day-invalid" ? <DayExampleMessage /> : t(problem);
}

function LabelledField({ problem, ...props }: FieldProps) {
  const id = useId();
  const errorId = useId();
  const { kind, label, required } = props.field;
  if (kind === "checkbox") {
    return <CheckboxField problem={problem} {...props} />;
  }
  const Control = CONTROLS[kind];
  return (
    <FormField>
      <FormLabel
        htmlFor={id}
        required={required}
        className="leading-snug wrap-anywhere"
      >
        {label}
      </FormLabel>
      <Control
        {...props}
        attributes={{
          id,
          "aria-required": required,
          "aria-invalid": problem !== undefined,
          "aria-describedby": problem && errorId,
        }}
      />
      <FormError id={errorId}>
        {problem && <ProblemMessage problem={problem} />}
      </FormError>
    </FormField>
  );
}

interface TransitionFieldsProps extends AnswerForm {
  fields: readonly TransitionFieldView[];
  problems: readonly (FieldProblem | undefined)[];
  readOnly: boolean;
}

export function TransitionFields({
  fields,
  problems,
  ...form
}: TransitionFieldsProps) {
  return fields.map((field, index) => (
    <LabelledField
      key={field.name}
      field={field}
      index={index}
      problem={problems[index]}
      {...form}
    />
  ));
}
