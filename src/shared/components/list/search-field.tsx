"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import type { UpdateUrlParams } from "@/shared/hooks/use-list-url-params";
import { MAX_SEARCH_LENGTH } from "@/shared/lib/list/search-limit";

export interface SearchFieldProps {
  label: string;
  value: string | undefined;
  update: UpdateUrlParams;
}

export function SearchField({ label, value, update }: SearchFieldProps) {
  const t = useTranslations("common");
  const current = value ?? "";
  const [draft, setDraft] = useState(current);
  const [syncedValue, setSyncedValue] = useState(current);
  const [submitted, setSubmitted] = useState(current);
  const text = draft.trim();

  if (current !== syncedValue) {
    setSyncedValue(current);
    setSubmitted(current);
    if (text === submitted && text !== current) {
      setDraft(current);
    }
  }

  function submit(search: string) {
    if (search === submitted) {
      return;
    }
    setSubmitted(search);
    update((params) => {
      if (search) {
        params.set("search", search);
      } else {
        params.delete("search");
      }
      params.delete("page");
    });
  }

  function changeDraft(next: string) {
    setDraft(next);
    if (next === "") {
      submit("");
    }
  }

  return (
    <form
      role="search"
      className="w-full sm:w-64"
      onSubmit={(event) => {
        event.preventDefault();
        submit(text);
      }}
    >
      <Input
        type="search"
        aria-label={label}
        placeholder={t("search-placeholder")}
        value={draft}
        maxLength={MAX_SEARCH_LENGTH}
        onChange={(event) => changeDraft(event.target.value)}
        onBlur={() => submit(text)}
      />
    </form>
  );
}
