"use client";

import { memo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, type Control } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DecimalField } from "@/shared/components/fields/decimal-field";
import { MoneyField } from "@/shared/components/fields/money-field";
import { PercentField } from "@/shared/components/fields/percent-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { formatMoney } from "@/shared/lib/numbers";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { LabelledField } from "./labelled-field";
import type {
  ItemFormValues,
  KnownItem,
  QuoteFormValues,
} from "./quote-form-values";

const searchVariants = fetchOptions("/api/catalog/variants/options");

interface ItemRowProps {
  control: Control<QuoteFormValues>;
  index: number;
  initial: Pick<ItemFormValues, "kind" | "variantId" | "variantName">;
  known: KnownItem;
  currency: string;
  taxRates: readonly SelectOption[];
  wrongFields: string;
  canRemove: boolean;
  isLocked: boolean;
  onRemove: (index: number) => void;
  onProductChange: (index: number) => void;
}

const TEXT_FIELDS = [
  {
    name: "name",
    label: "field-item-name",
    problem: "invalid-item-name",
    required: true,
  },
  {
    name: "code",
    label: "field-item-code",
    problem: "invalid-item-code",
    required: false,
  },
  {
    name: "unitName",
    label: "field-item-unit",
    problem: "invalid-item-unit",
    required: true,
  },
] as const;

function PriceNote({
  known,
  currency,
}: Pick<ItemRowProps, "known" | "currency">) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  if (known === null) {
    return (
      <p className="text-sm text-destructive">{t("item-not-available")}</p>
    );
  }
  if (!known?.listPrice) {
    return null;
  }
  return (
    <p className="text-sm wrap-anywhere text-muted-foreground">
      {t("item-list-price", {
        price: formatMoney(known.listPrice, currency, locale),
        unit: known.unitName,
        name: known.priceListName ?? "",
      })}
    </p>
  );
}

export const ItemRow = memo(function ItemRow({
  control,
  index,
  initial,
  known,
  currency,
  taxRates,
  wrongFields,
  canRemove,
  isLocked,
  onRemove,
  onProductChange,
}: ItemRowProps) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  // WHY: a row added or removed gives every row its current product, but still the name of the first one.
  const [saved] = useState(initial);
  const isTyped = saved.kind === "typed";
  const wrong = new Set(wrongFields.split(","));
  const isPriceTyped = isTyped || known?.listPrice === null;
  const number = index + 1;

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <fieldset className="min-w-0 space-y-4">
        <legend className="sr-only">{t("item-number", { number })}</legend>
        {isTyped ? (
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {TEXT_FIELDS.map(({ name, label, problem, required }) => (
              <LabelledField
                key={name}
                label={t(label)}
                required={required}
                problem={wrong.has(name) ? t(problem) : undefined}
              >
                {(attributes) => (
                  <Input
                    {...attributes}
                    autoComplete="off"
                    readOnly={isLocked}
                    {...control.register(`items.${index}.${name}`)}
                  />
                )}
              </LabelledField>
            ))}
            <LabelledField
              label={t("field-item-tax-rate")}
              required
              problem={
                wrong.has("taxRateId") ? t("invalid-tax-rate") : undefined
              }
            >
              {(attributes) => (
                <Controller
                  control={control}
                  name={`items.${index}.taxRateId`}
                  render={({ field }) => (
                    <SearchableSelect
                      {...attributes}
                      {...field}
                      options={taxRates}
                      readOnly={isLocked}
                    />
                  )}
                />
              )}
            </LabelledField>
            <LabelledField
              label={t("field-item-description")}
              className="sm:col-span-2"
              problem={
                wrong.has("description") ? t("invalid-description") : undefined
              }
            >
              {(attributes) => (
                <Textarea
                  {...attributes}
                  rows={2}
                  readOnly={isLocked}
                  {...control.register(`items.${index}.description`)}
                />
              )}
            </LabelledField>
          </div>
        ) : (
          <div className="space-y-2">
            <LabelledField
              label={t("field-item-product")}
              required
              problem={
                wrong.has("variantId") && known !== null
                  ? t("invalid-product")
                  : undefined
              }
            >
              {(attributes) => (
                <Controller
                  control={control}
                  name={`items.${index}.variantId`}
                  render={({ field }) => (
                    <SearchableSelect
                      {...attributes}
                      {...field}
                      onChange={(variantId) => {
                        field.onChange(variantId);
                        onProductChange(index);
                      }}
                      aria-invalid={wrong.has("variantId") || known === null}
                      selected={
                        saved.variantId === null
                          ? null
                          : {
                              value: saved.variantId,
                              label: saved.variantName,
                            }
                      }
                      search={searchVariants}
                      readOnly={isLocked}
                    />
                  )}
                />
              )}
            </LabelledField>
            <PriceNote known={known} currency={currency} />
          </div>
        )}
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <LabelledField
            label={t("field-item-quantity")}
            required
            problem={wrong.has("quantity") ? t("invalid-quantity") : undefined}
          >
            {(attributes) => (
              <Controller
                control={control}
                name={`items.${index}.quantity`}
                render={({ field }) => (
                  <DecimalField
                    {...attributes}
                    {...field}
                    unit={isTyped ? undefined : known?.unitName}
                    readOnly={isLocked}
                  />
                )}
              />
            )}
          </LabelledField>
          {isPriceTyped && (
            <LabelledField
              label={t("field-item-price")}
              required
              hint={isTyped ? undefined : t("item-no-list-price")}
              problem={wrong.has("unitPrice") ? t("invalid-price") : undefined}
            >
              {(attributes) => (
                <Controller
                  control={control}
                  name={`items.${index}.unitPrice`}
                  render={({ field }) => (
                    <MoneyField
                      {...attributes}
                      {...field}
                      currency={currency}
                      readOnly={isLocked}
                    />
                  )}
                />
              )}
            </LabelledField>
          )}
          <LabelledField
            label={t("field-item-discount")}
            required
            problem={
              wrong.has("discountPercent") ? t("invalid-discount") : undefined
            }
          >
            {(attributes) => (
              <Controller
                control={control}
                name={`items.${index}.discountPercent`}
                render={({ field }) => (
                  <PercentField
                    {...attributes}
                    {...field}
                    readOnly={isLocked}
                  />
                )}
              />
            )}
          </LabelledField>
        </div>
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium tabular-nums">
            {known?.net &&
              t("item-net", { net: formatMoney(known.net, currency, locale) })}
          </p>
          {canRemove && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLocked}
              aria-label={t("item-remove", { number })}
              onClick={() => onRemove(index)}
            >
              {t("remove")}
            </Button>
          )}
        </div>
      </fieldset>
    </li>
  );
});
