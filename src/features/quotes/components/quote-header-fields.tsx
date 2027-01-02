"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, type UseFormReturn } from "react-hook-form";
import { currencyOptions } from "@/features/catalog/currency-options";
import { DayField } from "@/shared/components/fields/day-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { QuoteDetails } from "../contracts/quote.types";
import { LabelledField } from "./labelled-field";
import type { QuoteFormValues } from "./quote-form-values";

interface QuoteHeaderFieldsProps {
  form: UseFormReturn<QuoteFormValues>;
  quote: QuoteDetails | undefined;
  owners: readonly SelectOption[];
  companyId: string | null;
  wrong: ReadonlySet<string>;
  isLocked: boolean;
}

const searchCompanies = fetchOptions("/api/contacts/companies/options");

function toOption(
  record: { id: string; name: string } | null | undefined,
): SelectOption | null {
  return record ? { value: record.id, label: record.name } : null;
}

export function QuoteHeaderFields({
  form: { control, setValue },
  quote,
  owners,
  companyId,
  wrong,
  isLocked,
}: QuoteHeaderFieldsProps) {
  const t = useTranslations("quotes");
  const currencies = currencyOptions(useLocale());
  const wasSent = quote?.wasSent ?? false;
  const searchPeople = useMemo(
    () => fetchOptions(`/api/contacts/people/options?companyId=${companyId}`),
    [companyId],
  );
  const savedOwner = toOption(quote?.owner);
  const ownerOptions =
    savedOwner && owners.every(({ value }) => value !== savedOwner.value)
      ? [...owners, savedOwner]
      : owners;

  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <LabelledField
        label={t("field-company")}
        required
        hint={wasSent ? t("fixed-after-sending") : undefined}
        problem={wrong.has("companyId") ? t("invalid-company") : undefined}
      >
        {(attributes) => (
          <Controller
            control={control}
            name="companyId"
            render={({ field }) => (
              <SearchableSelect
                {...attributes}
                {...field}
                onChange={(next) => {
                  field.onChange(next);
                  setValue("personId", null, { shouldDirty: true });
                }}
                selected={toOption(quote?.company)}
                search={searchCompanies}
                readOnly={isLocked || wasSent}
              />
            )}
          />
        )}
      </LabelledField>
      <LabelledField
        label={t("field-person")}
        hint={companyId === null ? t("person-hint") : undefined}
      >
        {(attributes) => (
          <Controller
            key={companyId}
            control={control}
            name="personId"
            render={({ field }) => (
              <SearchableSelect
                {...attributes}
                {...field}
                selected={toOption(quote?.person)}
                search={searchPeople}
                readOnly={isLocked}
                disabled={companyId === null}
              />
            )}
          />
        )}
      </LabelledField>
      <LabelledField
        label={t("field-valid-until")}
        required
        hint={t("valid-until-hint")}
        problem={wrong.has("validUntil") ? t("invalid-day") : undefined}
      >
        {(attributes) => (
          <Controller
            control={control}
            name="validUntil"
            render={({ field }) => (
              <DayField {...attributes} {...field} readOnly={isLocked} />
            )}
          />
        )}
      </LabelledField>
      <LabelledField
        label={t("field-currency")}
        required
        hint={wasSent ? t("fixed-after-sending") : undefined}
        problem={wrong.has("currency") ? t("invalid-currency") : undefined}
      >
        {(attributes) => (
          <Controller
            control={control}
            name="currency"
            render={({ field }) => (
              <SearchableSelect
                {...attributes}
                {...field}
                options={currencies}
                readOnly={isLocked || wasSent}
              />
            )}
          />
        )}
      </LabelledField>
      <LabelledField label={t("field-owner")}>
        {(attributes) => (
          <Controller
            control={control}
            name="ownerId"
            render={({ field }) => (
              <SearchableSelect
                {...attributes}
                {...field}
                options={ownerOptions}
                readOnly={isLocked}
              />
            )}
          />
        )}
      </LabelledField>
    </div>
  );
}
