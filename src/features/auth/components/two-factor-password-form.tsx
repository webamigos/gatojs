"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { Link } from "@/i18n/routing";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { useSubmitError, type SubmitValue } from "./use-submit-error";

const FIELD_ID = "two-factor-password";

interface TwoFactorPasswordFormProps {
  submitLabel: string;
  refreshing: boolean;
  onSubmit: SubmitValue;
  onCancel?: () => void;
}

export function TwoFactorPasswordForm({
  submitLabel,
  refreshing,
  onSubmit,
  onCancel,
}: TwoFactorPasswordFormProps): ReactNode {
  const t = useTranslations("auth");
  const tAll = useTranslations();
  const { errorKey, send } = useSubmitError(onSubmit);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ defaultValues: { password: "" } });
  const busy = isSubmitting || refreshing;

  return (
    <form
      method="post"
      onSubmit={handleSubmit(({ password }) => send(password))}
      className="space-y-4"
    >
      {errorKey !== null && (
        <p role="alert" className="text-sm text-destructive">
          {tAll(errorKey)}
        </p>
      )}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={FIELD_ID}>{t("two-factor-password-label")}</Label>
          <Link
            href="/forgot-password"
            className="text-sm text-primary underline"
          >
            {t("forgot-password")}
          </Link>
        </div>
        <PasswordInput
          id={FIELD_ID}
          autoComplete="current-password"
          autoFocus={onCancel !== undefined}
          showPasswordLabel={t("show-password")}
          hidePasswordLabel={t("hide-password")}
          aria-invalid={!!errors.password}
          {...register("password", { required: true })}
        />
        {errors.password && (
          <p className="text-xs text-destructive">
            {t("error-current-password-required")}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onCancel}
          >
            {tAll("common.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
