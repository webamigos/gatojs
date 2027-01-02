"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { LabelledField } from "./labelled-field";

interface PeopleFieldProps {
  members: readonly SelectOption[];
  value: readonly string[];
  isLocked: boolean;
  problem?: string;
  onChange: (ids: string[]) => void;
}

export function PeopleField({
  members,
  value,
  isLocked,
  problem,
  onChange,
}: PeopleFieldProps) {
  const t = useTranslations("inquiries");
  const inputRef = useRef<HTMLInputElement>(null);
  const shouldFocus = useRef(false);

  // WHY: the chosen name leaves the field and a removed person takes the button away, so the focus
  // would be lost.
  useEffect(() => {
    if (shouldFocus.current) {
      shouldFocus.current = false;
      inputRef.current?.focus();
    }
  }, [value.length]);

  function change(ids: string[]) {
    shouldFocus.current = true;
    onChange(ids);
  }

  const chosen = members.filter((member) => value.includes(member.value));
  const others = members.filter((member) => !value.includes(member.value));

  return (
    <div className="space-y-3">
      <LabelledField
        label={t("field-notified")}
        hint={t("notified-hint")}
        problem={problem}
      >
        {(control) => (
          <SearchableSelect
            {...control}
            key={value.length}
            ref={inputRef}
            placeholder={t("notified-add")}
            value={null}
            onChange={(id) => id !== null && change([...value, id])}
            options={others}
            readOnly={isLocked}
            className="w-full sm:max-w-sm"
          />
        )}
      </LabelledField>
      {chosen.length === 0 ? (
        <p className="text-sm">{t("notified-nobody")}</p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label={t("field-notified")}>
          {chosen.map(({ value: id, label }) => (
            <li
              key={id}
              className="flex max-w-full items-center gap-1 rounded-md border pl-3 text-sm"
            >
              <span className="wrap-anywhere">{label}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("remove-person", { name: label })}
                disabled={isLocked}
                onClick={() => change(value.filter((other) => other !== id))}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
