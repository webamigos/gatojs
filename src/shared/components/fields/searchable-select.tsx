"use client";

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type Ref,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxClear,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxStatus,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { MAX_SEARCH_LENGTH } from "@/shared/lib/list/search-limit";
import { chosenOption } from "@/shared/lib/options/chosen-option";
import type { SearchOptions } from "@/shared/lib/options/option-page";
import {
  createOptionSearch,
  type OptionSearchState,
} from "@/shared/lib/options/option-search";
import type { SelectOption } from "@/shared/lib/options/select-option";

interface SearchableSelectBaseProps {
  id?: string;
  name?: string;
  value: string | null;
  onChange: (value: string | null) => void;
  onBlur?: () => void;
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

export interface SelectFromPageProps extends SearchableSelectBaseProps {
  options: readonly SelectOption[];
  search?: undefined;
}

export interface SelectFromServerProps extends SearchableSelectBaseProps {
  search: SearchOptions;
  options?: undefined;
}

export type SearchableSelectProps = SelectFromPageProps | SelectFromServerProps;

const NO_OPTIONS: readonly SelectOption[] = [];

function searchStatusKey({ phase, hasMore }: OptionSearchState) {
  if (phase === "searching") {
    return "select-searching";
  }
  if (phase === "failed") {
    return "select-error";
  }
  return hasMore ? "select-more" : null;
}

function typedText({ target }: Event): string {
  return target instanceof HTMLInputElement ? target.value : "";
}

function hasSameValue(option: SelectOption, other: SelectOption): boolean {
  return option.value === other.value;
}

export function SearchableSelect({
  name,
  value,
  onChange,
  options = NO_OPTIONS,
  search,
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

  const [optionSearch] = useState(createOptionSearch);
  const found = useSyncExternalStore(
    optionSearch.subscribe,
    optionSearch.state,
    optionSearch.state,
  );

  useEffect(
    () => (open ? () => optionSearch.close() : undefined),
    [open, optionSearch],
  );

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
  const statusKey = searchStatusKey(found);
  const canClear = current !== null && !disabled && !readOnly;

  function changeOpen(
    requested: boolean,
    { reason, event }: ComboboxPrimitive.Root.ChangeEventDetails,
  ) {
    const next = requested && !readOnly;
    setOpen(next);
    if (search && next && !open) {
      optionSearch.open(
        search,
        reason === "input-change" ? typedText(event) : "",
      );
    }
  }

  function changeText(
    text: string,
    { reason }: ComboboxPrimitive.Root.ChangeEventDetails,
  ) {
    if (search && open && reason === "input-change") {
      optionSearch.type(search, text);
    }
  }

  function choose(
    option: SelectOption | null,
    { reason }: ComboboxPrimitive.Root.ChangeEventDetails,
  ) {
    if (search && open && reason === "clear-press") {
      optionSearch.open(search, "");
    }
    if (option === null && current === null) {
      return;
    }
    const next = option?.value ?? null;
    setPicked(option);
    setCurrent(next);
    onChange(next);
  }

  function retryAfterFailure() {
    if (search && found.phase === "failed") {
      optionSearch.retry(search);
    }
  }

  return (
    <Combobox
      items={search ? found.options : options}
      filter={search ? null : undefined}
      value={chosen}
      onValueChange={choose}
      isItemEqualToValue={hasSameValue}
      open={open}
      onOpenChange={changeOpen}
      onInputValueChange={changeText}
      name={name}
      disabled={disabled}
      readOnly={readOnly}
      locale={locale}
      autoHighlight
    >
      <ComboboxInput
        {...inputProps}
        maxLength={search ? MAX_SEARCH_LENGTH : undefined}
        onKeyDown={(event) => {
          // WHY: on a closed list Base UI clears the value on Escape and keeps a dialog open.
          if (event.key === "Escape" && !open) {
            event.preventBaseUIHandler();
          }
          // WHY: the options on the screen still belong to an older text.
          if (event.key === "Enter" && open && found.phase !== "ready") {
            event.preventDefault();
            event.preventBaseUIHandler();
            retryAfterFailure();
          }
        }}
      >
        {canClear && <ComboboxClear aria-label={t("select-clear")} />}
        {!canClear && !readOnly && (
          <ComboboxTrigger aria-label={t("select-open")} />
        )}
      </ComboboxInput>
      <ComboboxContent>
        <ComboboxEmpty>
          {found.phase === "ready" && t("select-empty")}
        </ComboboxEmpty>
        <ComboboxList>
          {(option: SelectOption) => (
            <ComboboxItem key={option.value} value={option}>
              {option.label}
            </ComboboxItem>
          )}
        </ComboboxList>
        {search && <ComboboxStatus>{statusKey && t(statusKey)}</ComboboxStatus>}
        {found.phase === "failed" && (
          <div className="px-2 pb-2 text-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={retryAfterFailure}
            >
              {t("select-retry")}
            </Button>
          </div>
        )}
      </ComboboxContent>
    </Combobox>
  );
}
