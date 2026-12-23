"use client";

import type { ClipboardEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizeTotpCode } from "../lib/two-factor-code";
import { QrCode } from "./qr-code";
import { useSubmitError, type SubmitValue } from "./use-submit-error";

const FIELD_ID = "two-factor-first-code";

function secretOf(totpUri: string): string {
  return new URL(totpUri).searchParams.get("secret") ?? "";
}

function inGroupsOfFour(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, "$1 ");
}

export function TwoFactorSetup({
  totpUri,
  onSubmit,
}: {
  totpUri: string;
  onSubmit: SubmitValue;
}): ReactNode {
  const t = useTranslations("auth");
  const tAll = useTranslations();
  const { errorKey, send } = useSubmitError(onSubmit);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ defaultValues: { code: "" } });
  const secret = secretOf(totpUri);

  function copySecret(event: ClipboardEvent) {
    event.preventDefault();
    event.clipboardData.setData("text/plain", secret);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("two-factor-scan")}</p>
      <QrCode value={totpUri} label={t("two-factor-qr-label")} />
      <div className="space-y-1">
        <p className="text-sm font-medium">{t("two-factor-key-label")}</p>
        <code
          className="block select-all font-mono text-sm break-words"
          onCopy={copySecret}
        >
          {inGroupsOfFour(secret)}
        </code>
      </div>
      <form
        method="post"
        onSubmit={handleSubmit(({ code }) => send(normalizeTotpCode(code)))}
        className="space-y-4"
      >
        {errorKey !== null && (
          <p role="alert" className="text-sm text-destructive">
            {tAll(errorKey)}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor={FIELD_ID}>{t("two-factor-code-label")}</Label>
          <Input
            id={FIELD_ID}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            aria-invalid={!!errors.code}
            {...register("code", {
              validate: (value) => normalizeTotpCode(value) !== "",
            })}
          />
        </div>
        <Button type="submit" disabled={isSubmitting}>
          {t("two-factor-confirm")}
        </Button>
      </form>
    </div>
  );
}
