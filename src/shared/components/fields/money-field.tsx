"use client";

import { useLocale } from "next-intl";
import { currencyUnits } from "@/shared/lib/numbers";
import { DecimalField, type DecimalFieldProps } from "./decimal-field";

export interface MoneyFieldProps extends Omit<
  DecimalFieldProps,
  "unit" | "unitPosition" | "acceptedUnits" | "minimumFractionDigits"
> {
  currency: string;
}

export function MoneyField({ currency, ...props }: MoneyFieldProps) {
  const { shown, position, accepted, fractionDigits } = currencyUnits(
    currency,
    useLocale(),
  );
  return (
    <DecimalField
      {...props}
      unit={shown}
      unitPosition={position}
      acceptedUnits={accepted}
      minimumFractionDigits={fractionDigits}
    />
  );
}
