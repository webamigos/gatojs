"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, type UseFormReturn } from "react-hook-form";
import { currencyOptions } from "@/features/catalog/currency-options";
import { Label } from "@/components/ui/label";
import { DayField } from "@/shared/components/fields/day-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { BUYER_KINDS, type BuyerKind } from "../contracts/buyer-kind";
import type { NewCustomer, QuoteDetails } from "../contracts/quote.types";
import { BUYER_LABELS } from "./buyer-labels";
import { LabelledField } from "./labelled-field";
import type { QuoteFormValues } from "./quote-form-values";

interface QuoteHeaderFieldsProps {
  form: UseFormReturn<QuoteFormValues>;
  quote: QuoteDetails | undefined;
  customer: Pick<QuoteDetails, "company" | "person"> | NewCustomer | null;
  owners: readonly SelectOption[];
  buyerKind: BuyerKind;
  companyId: string | null;
  wrong: ReadonlySet<string>;
  isLocked: boolean;
}

const searchCompanies = fetchOptions("/api/contacts/companies/options");
const searchPrivatePersons = fetchOptions("/api/contacts/people/options");

function toOption(
  record: { id: string; name: string } | null | undefined,
): SelectOption | null {
  return record ? { value: record.id, label: record.name } : null;
}

export function QuoteHeaderFields({
  form: { control, setValue },
  quote,
  customer,
  owners,
  buyerKind,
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
      <div className="sm:col-span-2">
        <Controller
          control={control}
          name="buyerKind"
          render={({ field: { value, onChange } }) => (
            <RadioGroup
              aria-label={t("field-buyer-kind")}
              className="flex flex-wrap gap-x-6"
              value={value}
              onValueChange={(next) => {
                onChange(next);
                setValue("companyId", null, { shouldDirty: true });
                setValue("personId", null, { shouldDirty: true });
              }}
              readOnly={isLocked || wasSent}
            >
              {BUYER_KINDS.map((kind) => (
                <Label
                  key={kind}
                  className="flex items-center gap-2 font-normal"
                >
                  <RadioGroupItem value={kind} />
                  {t(BUYER_LABELS[kind])}
                </Label>
              ))}
            </RadioGroup>
          )}
        />
      </div>
      {buyerKind === "person" ? (
        <LabelledField
          label={t("field-private-person")}
          required
          className="sm:col-span-2"
          hint={wasSent ? t("fixed-after-sending") : undefined}
          problem={
            wrong.has("personId") ? t("invalid-private-person") : undefined
          }
        >
          {(attributes) => (
            <Controller
              key="private"
              control={control}
              name="personId"
              render={({ field }) => (
                <SearchableSelect
                  {...attributes}
                  {...field}
                  selected={
                    customer?.person
                      ? {
                          value: customer.person.id,
                          label: customer.person.name || t("customer-erased"),
                        }
                      : null
                  }
                  search={searchPrivatePersons}
                  readOnly={isLocked || wasSent}
                />
              )}
            />
          )}
        </LabelledField>
      ) : (
        <>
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
                    selected={toOption(customer?.company)}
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
                    selected={toOption(customer?.person)}
                    search={searchPeople}
                    readOnly={isLocked}
                    disabled={companyId === null}
                  />
                )}
              />
            )}
          </LabelledField>
        </>
      )}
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
