"use client";

import { useId, useMemo, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useFormContext } from "react-hook-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  FormError,
  FormField,
  FormHint,
  FormLabel,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { countryOptions } from "../country-options";
import type { CompanyFormValues } from "./company-form-values";

interface LabelledField {
  name: keyof CompanyFormValues;
  label: string;
  isLocked: boolean;
}

function useFieldProblem(name: keyof CompanyFormValues) {
  const t = useTranslations("contacts");
  const {
    formState: { errors },
  } = useFormContext<CompanyFormValues>();
  return errors[name] && t(`invalid-${name}`);
}

export function FormSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 id={titleId}>{title}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {children}
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

export function TextField({
  name,
  label,
  isLocked,
  required = false,
  type = "text",
}: LabelledField & { required?: boolean; type?: "text" | "email" | "tel" }) {
  const id = useId();
  const errorId = useId();
  const { register } = useFormContext<CompanyFormValues>();
  const problem = useFieldProblem(name);
  return (
    <FormField>
      <FormLabel htmlFor={id} required={required}>
        {label}
      </FormLabel>
      <Input
        id={id}
        type={type}
        autoComplete="off"
        readOnly={isLocked}
        aria-required={required}
        aria-invalid={problem !== undefined}
        aria-describedby={problem && errorId}
        {...register(name)}
      />
      <FormError id={errorId}>{problem}</FormError>
    </FormField>
  );
}

function ChoiceField({
  name,
  label,
  isLocked,
  hint,
  options,
  selected,
}: LabelledField & {
  hint?: string;
  options: readonly SelectOption[];
  selected?: SelectOption | null;
}) {
  const id = useId();
  const errorId = useId();
  const hintId = useId();
  const { control } = useFormContext<CompanyFormValues>();
  const problem = useFieldProblem(name);
  return (
    <FormField>
      <FormLabel htmlFor={id}>{label}</FormLabel>
      <Controller
        control={control}
        name={name}
        render={({ field: { value, onChange, onBlur, ref } }) => (
          <SearchableSelect
            ref={ref}
            id={id}
            value={value || null}
            onChange={(next) => onChange(next ?? "")}
            onBlur={onBlur}
            options={options}
            selected={selected}
            readOnly={isLocked}
            aria-invalid={problem !== undefined}
            aria-describedby={problem ? errorId : hint && hintId}
          />
        )}
      />
      {hint && problem === undefined && <FormHint id={hintId}>{hint}</FormHint>}
      <FormError id={errorId}>{problem}</FormError>
    </FormField>
  );
}

export function CountryField({ isLocked }: { isLocked: boolean }) {
  const t = useTranslations("contacts");
  const locale = useLocale();
  const options = useMemo(() => countryOptions(locale), [locale]);
  return (
    <ChoiceField
      name="country"
      label={t("field-country")}
      options={options}
      isLocked={isLocked}
    />
  );
}

export function OwnerField({
  owners,
  owner,
  isLocked,
}: {
  owners: readonly SelectOption[];
  owner: SelectOption | null;
  isLocked: boolean;
}) {
  const t = useTranslations("contacts");
  return (
    <ChoiceField
      name="ownerId"
      label={t("field-owner")}
      hint={t("owner-hint")}
      options={owners}
      selected={owner}
      isLocked={isLocked}
    />
  );
}
