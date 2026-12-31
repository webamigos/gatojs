"use client";

import { DecimalField, type DecimalFieldProps } from "./decimal-field";

export type PercentFieldProps = Omit<
  DecimalFieldProps,
  "unit" | "unitPosition" | "acceptedUnits" | "minimumFractionDigits"
>;

export function PercentField(props: PercentFieldProps) {
  return <DecimalField {...props} unit="%" />;
}
