"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { Link, useRouter } from "@/i18n/routing";
import { authClient } from "@/shared/lib/auth/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { continuesOAuthFlow } from "../lib/oauth-continuation";
import { openNextPath } from "../lib/open-next-path";
import { normalizeBackupCode, normalizeTotpCode } from "../lib/two-factor-code";
import { twoFactorErrorKey } from "../lib/two-factor-error";
import { OAuthRequestExpired } from "./oauth-request-expired";
import { useOAuthRequest } from "./use-oauth-request";
import { usePageQuery } from "./use-page-query";

export interface TwoFactorFormProps {
  next?: string;
}

interface CodeValues {
  code: string;
}

const ALREADY_SIGNED_IN = "TWO_FACTOR_NOT_PENDING";
const CONNECTION_ERROR_KEY = "errors.connection";

const APP_VIEW = {
  title: "two-factor-code-title",
  label: "two-factor-code-label",
  switchLabel: "two-factor-use-backup",
  normalize: normalizeTotpCode,
  verify: (code: string) => authClient.twoFactor.verifyTotp({ code }),
  inputProps: { inputMode: "numeric", autoComplete: "one-time-code" },
} as const;

const BACKUP_VIEW = {
  title: "two-factor-use-backup",
  label: "two-factor-backup-label",
  switchLabel: "two-factor-use-app",
  normalize: normalizeBackupCode,
  verify: (code: string) => authClient.twoFactor.verifyBackupCode({ code }),
  inputProps: {
    autoComplete: "off",
    autoCapitalize: "none",
    autoCorrect: "off",
    spellCheck: false,
  },
} as const;

export function TwoFactorForm({ next }: TwoFactorFormProps) {
  const router = useRouter();
  const t = useTranslations("auth");
  const tAll = useTranslations();
  const query = usePageQuery();
  const [usesBackupCode, setUsesBackupCode] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const oauthRequest = useOAuthRequest();
  const view = usesBackupCode ? BACKUP_VIEW : APP_VIEW;

  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<CodeValues>({ defaultValues: { code: "" } });
  const busy = isSubmitting || accepted;

  function clearErrors() {
    setErrorKey(null);
    oauthRequest.clearExpired();
  }

  async function onSubmit(values: CodeValues) {
    clearErrors();
    try {
      const { data, error } = await view.verify(view.normalize(values.code));
      if (error && error.code !== ALREADY_SIGNED_IN) {
        if (!oauthRequest.noteExpired(error)) {
          setErrorKey(twoFactorErrorKey(error));
        }
        return;
      }
      setAccepted(true);
      if (continuesOAuthFlow(data)) {
        return;
      }
      openNextPath(router, next);
    } catch {
      setErrorKey(CONNECTION_ERROR_KEY);
    }
  }

  function switchView() {
    flushSync(() => {
      reset();
      clearErrors();
      setUsesBackupCode(!usesBackupCode);
    });
    setFocus("code");
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{t(view.title)}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          method="post"
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-4"
        >
          {oauthRequest.expired && <OAuthRequestExpired />}
          {errorKey !== null && (
            <p role="alert" className="text-sm text-destructive">
              {tAll(errorKey)}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="code">{t(view.label)}</Label>
            <Input
              key={view.label}
              id="code"
              type="text"
              autoFocus
              aria-invalid={!!errors.code}
              {...view.inputProps}
              {...register("code", {
                validate: (value) => view.normalize(value) !== "",
              })}
            />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>
            {t("two-factor-confirm")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={busy}
            onClick={switchView}
          >
            {t(view.switchLabel)}
          </Button>
          {usesBackupCode && (
            <p className="text-sm text-center text-muted-foreground">
              {t("two-factor-lost-phone")}
            </p>
          )}
          <p className="text-sm text-center text-muted-foreground">
            <Link href={`/sign-in${query}`} className="text-primary underline">
              {t("forgot-password-back")}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
