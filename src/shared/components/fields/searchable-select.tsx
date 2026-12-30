"use client";

import { useMemo, useState, type Ref } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Combobox,
  ComboboxClear,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { chosenOption } from "@/shared/lib/options/chosen-option";
import type { SelectOption } from "@/shared/lib/options/select-option";

export interface SearchableSelectProps {
  id?: string;
  name?: string;
  value: string | null;
  onChange: (value: string | null) => void;
  onBlur?: () => void;
  options: readonly SelectOption[];
  selected?: SelectOption | null;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  ref?: Ref<HTMLInputElement>;
  "aria-label"?: string;
  "aria-required"?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

function hasSameValue(option: SelectOption, other: SelectOption): boolean {
  return option.value === other.value;
}

export function SearchableSelect({
  name,
  value,
  onChange,
  options,
  selected,
  disabled = false,
  readOnly = false,
  ...inputProps
}: SearchableSelectProps) {
  const t = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [syncedValue, setSyncedValue] = useState(value);
  const [current, setCurrent] = useState(value);
  const [picked, setPicked] = useState<SelectOption | null>(null);

  if (value !== syncedValue) {
    setSyncedValue(value);
    setCurrent(value);
  }
  if (readOnly && open) {
    setOpen(false);
  }

  const labelled = selected?.value === current ? selected : picked;
  const label = chosenOption(current, options, labelled)?.label ?? "";
  // WHY: Base UI resets the text being typed when the chosen object changes.
  const chosen = useMemo(
    () => (current === null ? null : { value: current, label }),
    [current, label],
  );
  const canClear = current !== null && !disabled && !readOnly;

  function choose(option: SelectOption | null) {
    if (option === null && current === null) {
      return;
    }
    const next = option?.value ?? null;
    setPicked(option);
    setCurrent(next);
    onChange(next);
  }

  return (
    <Combobox
      items={options}
      value={chosen}
      onValueChange={choose}
      isItemEqualToValue={hasSameValue}
      open={open}
      onOpenChange={setOpen}
      name={name}
      disabled={disabled}
      readOnly={readOnly}
      locale={locale}
      autoHighlight
    >
      <ComboboxInput
        {...inputProps}
        onKeyDown={(event) => {
          // WHY: on a closed list Base UI clears the value on Escape and keeps a dialog open.
          if (event.key === "Escape" && !open) {
            event.preventBaseUIHandler();
          }
        }}
      >
        {canClear && <ComboboxClear aria-label={t("select-clear")} />}
        {!canClear && !readOnly && (
          <ComboboxTrigger aria-label={t("select-open")} />
        )}
      </ComboboxInput>
      <ComboboxContent>
        <ComboboxEmpty>{t("select-empty")}</ComboboxEmpty>
        <ComboboxList>
          {(option: SelectOption) => (
            <ComboboxItem key={option.value} value={option}>
              {option.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
