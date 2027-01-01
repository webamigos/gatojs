"use client";

import { useTranslations } from "next-intl";
import { Controller, useFormContext } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { LabelledField } from "./labelled-field";
import type { ProductFormValues } from "./product-form-values";

interface ProductFieldsProps {
  units: readonly SelectOption[];
  rates: readonly SelectOption[];
  savedRate?: SelectOption;
  isLocked: boolean;
}

function ChoiceField({
  name,
  label,
  problem,
  options,
  selected,
  isLocked,
}: {
  name: "unitId" | "taxRateId";
  label: string;
  problem: string | undefined;
  options: readonly SelectOption[];
  selected?: SelectOption;
  isLocked: boolean;
}) {
  const { control } = useFormContext<ProductFormValues>();
  return (
    <LabelledField label={label} required problem={problem}>
      {(attributes) => (
        <Controller
          control={control}
          name={name}
          render={({ field: { value, onChange, onBlur, ref } }) => (
            <SearchableSelect
              {...attributes}
              ref={ref}
              value={value || null}
              onChange={(next) => onChange(next ?? "")}
              onBlur={onBlur}
              options={options}
              selected={selected}
              readOnly={isLocked}
            />
          )}
        />
      )}
    </LabelledField>
  );
}

export function ProductFields({
  units,
  rates,
  savedRate,
  isLocked,
}: ProductFieldsProps) {
  const t = useTranslations("catalog");
  const {
    register,
    formState: { errors },
  } = useFormContext<ProductFormValues>();
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <LabelledField
        label={t("field-name")}
        required
        problem={errors.name && t("invalid-name")}
        className="sm:col-span-2"
      >
        {(attributes) => (
          <Input
            {...attributes}
            autoComplete="off"
            readOnly={isLocked}
            {...register("name")}
          />
        )}
      </LabelledField>
      <ChoiceField
        name="unitId"
        label={t("field-unit")}
        problem={errors.unitId && t("invalid-unit")}
        options={units}
        isLocked={isLocked}
      />
      <ChoiceField
        name="taxRateId"
        label={t("field-tax-rate")}
        problem={errors.taxRateId && t("invalid-tax-rate")}
        options={rates}
        selected={savedRate}
        isLocked={isLocked}
      />
      <LabelledField
        label={t("field-description")}
        hint={t("description-hint")}
        problem={errors.description && t("invalid-description")}
        className="sm:col-span-2"
      >
        {(attributes) => (
          <Textarea
            {...attributes}
            rows={4}
            readOnly={isLocked}
            {...register("description")}
          />
        )}
      </LabelledField>
    </div>
  );
}
