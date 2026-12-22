"use client";

import { useId, type RefObject } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface EndpointUrlFieldProps {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  readOnly: boolean;
}

export function EndpointUrlField({
  inputRef,
  value,
  onChange,
  error,
  readOnly,
}: EndpointUrlFieldProps) {
  const t = useTranslations("webhooks");
  const tu = useTranslations("users");
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error !== null && errorId, readOnly && hintId]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("field-url")}</Label>
      <Input
        ref={inputRef}
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        readOnly={readOnly}
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="https://"
        className="read-only:bg-muted read-only:text-muted-foreground"
        aria-invalid={error !== null}
        aria-describedby={describedBy || undefined}
      />
      {error !== null && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {readOnly && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {tu("blocked-hint")}
        </p>
      )}
    </div>
  );
}
