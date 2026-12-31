"use client";

import { useId, type Ref } from "react";
import { useLocale } from "next-intl";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { enteredDecimal, shownDecimal } from "@/shared/lib/numbers";
import { cn } from "@/shared/lib/utils";
import { useTypedValue } from "./use-typed-value";

export interface DecimalFieldProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  unit?: string;
  unitPosition?: "start" | "end";
  acceptedUnits?: readonly string[];
  minimumFractionDigits?: number;
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  ref?: Ref<HTMLInputElement>;
  "aria-label"?: string;
  "aria-required"?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

export function DecimalField({
  name,
  value,
  onChange,
  onBlur,
  unit,
  unitPosition = "end",
  acceptedUnits = [],
  minimumFractionDigits,
  disabled = false,
  readOnly = false,
  className,
  "aria-describedby": describedBy,
  ...inputProps
}: DecimalFieldProps) {
  const locale = useLocale();
  const unitId = useId();
  const units = unit ? [unit, ...acceptedUnits] : acceptedUnits;
  const descriptionIds = [describedBy, unit && unitId].filter(Boolean);
  const { current, inputProps: typedProps } = useTypedValue({
    value,
    onChange,
    onBlur,
    show: (number) => shownDecimal(number, locale, minimumFractionDigits),
    read: (text) => enteredDecimal(text, locale, units),
  });

  return (
    <InputGroup
      aria-disabled={disabled || undefined}
      className={cn("bg-card shadow-xs pointer-coarse:h-10", className)}
    >
      <InputGroupInput
        {...inputProps}
        {...typedProps}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className="pointer-coarse:h-full"
        disabled={disabled}
        readOnly={readOnly}
        aria-describedby={descriptionIds.join(" ") || undefined}
      />
      {name && (
        <input type="hidden" name={name} value={current} disabled={disabled} />
      )}
      {unit && (
        <InputGroupAddon id={unitId} align={`inline-${unitPosition}`}>
          {unit}
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}
