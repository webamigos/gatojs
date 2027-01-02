"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { DecimalField } from "@/shared/components/fields/decimal-field";
import { MoneyField } from "@/shared/components/fields/money-field";
import type { VariantPrices } from "../contracts/price.types";
import { LabelledField } from "./labelled-field";
import type { PriceTextRow, RowProblem } from "./price-rows";

interface VariantPriceRowsProps {
  variant: VariantPrices;
  currency: string;
  rows: readonly PriceTextRow[];
  problems: readonly RowProblem[];
  isLocked: boolean;
  onChange: (rows: PriceTextRow[]) => void;
}

export function VariantPriceRows({
  variant: { code, name, unitName },
  currency,
  rows,
  problems,
  isLocked,
  onChange,
}: VariantPriceRowsProps) {
  const t = useTranslations("catalog");
  const changeRow = (key: number, next: Partial<PriceTextRow>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...next } : row)));
  const nextKey = Math.max(...rows.map(({ key }) => key)) + 1;

  return (
    <fieldset className="space-y-3 py-4">
      <legend className="float-left mb-3 w-full">
        <span className="font-medium wrap-anywhere">{name}</span>
        <span className="block text-sm wrap-anywhere text-muted-foreground">
          {code}
        </span>
      </legend>
      <div className="clear-both space-y-3">
        {rows.map(({ key, minQuantity, unitPrice }, index) => {
          const problem = problems[index] ?? {};
          return (
            <div key={key} className="flex flex-wrap items-start gap-4">
              <LabelledField
                label={t("field-from-quantity")}
                problem={problem.minQuantity && t(problem.minQuantity)}
                className="min-w-32 flex-1"
              >
                {(control) => (
                  <DecimalField
                    {...control}
                    value={minQuantity}
                    onChange={(value) => changeRow(key, { minQuantity: value })}
                    unit={unitName}
                    readOnly={isLocked}
                  />
                )}
              </LabelledField>
              <LabelledField
                label={t("field-net-price")}
                problem={problem.unitPrice && t(problem.unitPrice)}
                className="min-w-32 flex-1"
              >
                {(control) => (
                  <MoneyField
                    {...control}
                    currency={currency}
                    value={unitPrice}
                    onChange={(value) => changeRow(key, { unitPrice: value })}
                    readOnly={isLocked}
                  />
                )}
              </LabelledField>
              {rows.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  className="sm:mt-6"
                  disabled={isLocked}
                  aria-label={t("step-remove", { number: index + 1, name })}
                  onClick={() =>
                    onChange(rows.filter((row) => row.key !== key))
                  }
                >
                  {t("remove")}
                </Button>
              )}
            </div>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLocked}
          aria-label={t("step-add-of", { name })}
          onClick={() =>
            onChange([
              ...rows,
              { key: nextKey, minQuantity: "", unitPrice: "" },
            ])
          }
        >
          {t("step-add")}
        </Button>
      </div>
    </fieldset>
  );
}
