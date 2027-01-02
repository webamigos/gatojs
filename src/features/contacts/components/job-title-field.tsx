"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { LabelledField } from "./labelled-field";

interface JobTitleFieldProps {
  value: string;
  onChange: (value: string) => void;
  isLocked: boolean;
  isWrong: boolean;
}

export function JobTitleField({
  value,
  onChange,
  isLocked,
  isWrong,
}: JobTitleFieldProps) {
  const t = useTranslations("contacts");
  return (
    <LabelledField
      label={t("field-job-title")}
      problem={isWrong ? t("invalid-job-title") : undefined}
    >
      {(control) => (
        <Input
          {...control}
          autoComplete="off"
          value={value}
          readOnly={isLocked}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </LabelledField>
  );
}
