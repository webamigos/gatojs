"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/routing";
import { useAuthErrorMessage } from "@/shared/hooks/use-auth-error-message";
import { authClient } from "@/shared/lib/auth/client";
import { EMAIL_VERIFIED_CALLBACK_PATH } from "@/shared/lib/app/email-verification";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { signInSchema, type SignInValues } from "../contracts/auth.schemas";
import { continuesOAuthFlow } from "../lib/oauth-continuation";
import { openNextPath } from "../lib/open-next-path";
import type { AuthFormSlots } from "./auth-form-slots";
import { MagicLinkRequest } from "./magic-link-request";
import { MethodsSection } from "./methods-section";
import { OAuthRequestExpired } from "./oauth-request-expired";
import { useOAuthRequest } from "./use-oauth-request";
import {
  useSocialErrorToast,
  type SocialErrorProp,
} from "./use-social-error-toast";

export interface SignInFormProps {
  next?: string;
  slots?: AuthFormSlots;
  signUpOpen?: boolean;
  error?: SocialErrorProp;
  notice?: SocialErrorProp;
  magicLink?: { expiresInMinutes: number };
  passwordEnabled?: boolean;
  email?: string;
}

const EMAIL_NOT_VERIFIED = "EMAIL_NOT_VERIFIED";

// WHY: the auth client is already opening the code page, so the form must not navigate as well.
function needsTwoFactorCode(data: object): boolean {
  return "twoFactorRedirect" in data && data.twoFactorRedirect === true;
}

export function SignInForm({
  next,
  slots,
  signUpOpen,
  error,
  notice,
  magicLink,
  passwordEnabled = true,
  email: initialEmail,
}: SignInFormProps) {
  useSocialErrorToast(error);
  const router = useRouter();
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const tAll = useTranslations();
  const authErrorMessage = useAuthErrorMessage();
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const oauthRequest = useOAuthRequest();
  const [magicLinkSent, setMagicLinkSent] = useState(false);

  const {
    register,
    handleSubmit,
    trigger,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: initialEmail },
  });

  async function readValidEmail(): Promise<string | null> {
    return (await trigger("email")) ? getValues("email") : null;
  }

  async function onSubmit(values: SignInValues) {
    setUnverifiedEmail(null);
    oauthRequest.clearExpired();
    try {
      const result = await authClient.signIn.email(values);

      if (result.error?.code === EMAIL_NOT_VERIFIED) {
        setUnverifiedEmail(values.email);
        return;
      }

      if (result.error) {
        if (!oauthRequest.noteExpired(result.error)) {
          toast.error(authErrorMessage(result.error, t("error-sign-in")));
        }
        return;
      }

      if (needsTwoFactorCode(result.data) || continuesOAuthFlow(result.data)) {
        return;
      }

      openNextPath(router, next);
    } catch {
      toast.error(te("connection"));
    }
  }

  async function resendVerification(email: string) {
    setResending(true);
    try {
      const { error: refusal } = await authClient.sendVerificationEmail({
        email,
        callbackURL: EMAIL_VERIFIED_CALLBACK_PATH,
      });
      if (refusal) {
        toast.error(authErrorMessage(refusal, te("generic")));
        return;
      }
      toast.success(t("verify-email-resent"));
    } catch {
      toast.error(te("connection"));
    } finally {
      setResending(false);
    }
  }

  const emailField = (
    <div className="space-y-2">
      <Label htmlFor="email">{t("email")}</Label>
      <Input
        id="email"
        type="email"
        aria-invalid={!!errors.email}
        {...register("email")}
      />
      {errors.email && (
        <p className="text-xs text-destructive">{t("error-invalid-email")}</p>
      )}
    </div>
  );

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{t("sign-in-title")}</CardTitle>
        <CardDescription>
          {t(
            passwordEnabled
              ? "sign-in-description"
              : "sign-in-description-magic-link",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {slots?.header}
        {notice && (
          <p role="status" className="mb-4 text-sm text-muted-foreground">
            {tAll(notice.key, notice.values)}
          </p>
        )}
        {oauthRequest.expired && <OAuthRequestExpired />}
        {!magicLinkSent && unverifiedEmail !== null && (
          <div role="alert" className="mb-4 space-y-2 text-sm">
            <p className="text-destructive">{t("error-email-not-verified")}</p>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={resending}
              onClick={() => void resendVerification(unverifiedEmail)}
            >
              {t("verify-email-resend")}
            </Button>
          </div>
        )}
        {passwordEnabled && !magicLinkSent && (
          <form
            method="post"
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-4"
          >
            {emailField}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">{t("password")}</Label>
                <Link
                  href="/forgot-password"
                  className="text-sm text-primary underline"
                >
                  {t("forgot-password")}
                </Link>
              </div>
              <PasswordInput
                id="password"
                showPasswordLabel={t("show-password")}
                hidePasswordLabel={t("hide-password")}
                aria-invalid={!!errors.password}
                {...register("password")}
              />
              {errors.password && (
                <p className="text-xs text-destructive">
                  {t("error-password-required")}
                </p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? t("signing-in") : t("sign-in-submit")}
            </Button>
            {signUpOpen && (
              <p className="text-sm text-center text-muted-foreground">
                {t("no-account")}{" "}
                <Link href="/sign-up" className="text-primary underline">
                  {t("sign-up-submit")}
                </Link>
              </p>
            )}
          </form>
        )}
        {magicLink && (
          <div className={passwordEnabled ? "mt-4 space-y-4" : undefined}>
            {passwordEnabled && !magicLinkSent && (
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>{t("magic-link-divider")}</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
            <MagicLinkRequest
              next={next}
              expiresInMinutes={magicLink.expiresInMinutes}
              readEmail={readValidEmail}
              onSentChange={setMagicLinkSent}
              primary={!passwordEnabled}
            >
              {passwordEnabled ? null : emailField}
            </MagicLinkRequest>
          </div>
        )}
        {slots?.methods && <MethodsSection>{slots.methods}</MethodsSection>}
        {slots?.footer}
      </CardContent>
    </Card>
  );
}
