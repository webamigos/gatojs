"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/routing";
import { useAuthErrorMessage } from "@/shared/hooks/use-auth-error-message";
import { authClient } from "@/shared/lib/auth/client";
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
import { passwordMinLength } from "@/shared/lib/app/password-min-length";
import { emailVerificationRequired } from "@/shared/lib/app/email-verification";
import type { SignupFieldDefinition } from "@/shared/lib/modules/signup-fields";
import { signupFields as registeredSignupFields } from "@/modules.client.generated";
import { signUpSchema, type SignUpValues } from "../contracts/auth.schemas";
import type { AuthFormSlots } from "./auth-form-slots";
import {
  AuthFormContextProvider,
  type AuthFormContextValue,
} from "./auth-form-context";
import { MethodsSection } from "./methods-section";
import { SignupFieldInputs, useSignupFieldsForm } from "./signup-field-inputs";
import {
  useSocialErrorToast,
  type SocialErrorProp,
} from "./use-social-error-toast";

const SIGNUP_FIELD_ERROR_CODES = [
  "SIGNUP_FIELD_INVALID",
  "SIGNUP_CONSENT_OUTDATED",
] as const;

const REGISTERED_SIGNUP_FIELDS: readonly SignupFieldDefinition[] =
  registeredSignupFields.flatMap(
    (entry: { value: readonly SignupFieldDefinition[] }) => entry.value,
  );

export interface SignUpFormProps {
  invitationId?: string;
  slots?: AuthFormSlots;
  error?: SocialErrorProp;
  signupFields?: readonly SignupFieldDefinition[];
}

interface SignupFieldErrorLike {
  code?: string;
  fieldId?: unknown;
}

function signupFieldErrorOf(
  error: unknown,
): { fieldId: unknown; consentOutdated: boolean } | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const { code, fieldId } = error as SignupFieldErrorLike;
  if (!SIGNUP_FIELD_ERROR_CODES.some((candidate) => candidate === code)) {
    return null;
  }
  return { fieldId, consentOutdated: code === "SIGNUP_CONSENT_OUTDATED" };
}

export function SignUpForm({
  invitationId,
  slots,
  error,
  signupFields = REGISTERED_SIGNUP_FIELDS,
}: SignUpFormProps) {
  useSocialErrorToast(error);
  const router = useRouter();
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const authErrorMessage = useAuthErrorMessage();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
  });

  const signupFieldsForm = useSignupFieldsForm(signupFields);
  const formContext = useMemo<AuthFormContextValue>(
    () => ({
      mode: "sign-up",
      invitationId,
      collectSignupFields: signupFieldsForm.collect,
    }),
    [invitationId, signupFieldsForm.collect],
  );

  async function onSubmit(values: SignUpValues) {
    const signupFieldValues = await signupFieldsForm.collect();
    if (signupFieldValues === null) {
      return;
    }
    try {
      const withFields =
        signupFields.length === 0
          ? values
          : { ...values, signupFields: signupFieldValues };
      const payload = invitationId
        ? { ...withFields, invitationId }
        : withFields;
      const result = await authClient.signUp.email(payload);

      if (result.error) {
        const fieldError = signupFieldErrorOf(result.error);
        if (fieldError === null) {
          toast.error(authErrorMessage(result.error, t("error-sign-up")));
        } else if (!signupFieldsForm.showServerError(fieldError)) {
          toast.error(t("error-sign-up"));
        }
        return;
      }

      toast.success(
        emailVerificationRequired()
          ? t("verify-email-sent", { email: values.email })
          : t("sign-up-success"),
      );
      router.push("/sign-in");
    } catch {
      toast.error(te("connection"));
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{t("sign-up-title")}</CardTitle>
        <CardDescription>{t("sign-up-description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <AuthFormContextProvider value={formContext}>
          {slots?.header}
          <form
            method="post"
            onSubmit={handleSubmit(onSubmit, () => {
              void signupFieldsForm.collect();
            })}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="name">{t("name")}</Label>
              <Input
                id="name"
                aria-invalid={!!errors.name}
                {...register("name")}
              />
              {errors.name && (
                <p className="text-xs text-destructive">
                  {errors.name.type === "too_big"
                    ? t("error-name-too-long")
                    : t("error-name-required")}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">{t("email")}</Label>
              <Input
                id="email"
                type="email"
                aria-invalid={!!errors.email}
                {...register("email")}
              />
              {errors.email && (
                <p className="text-xs text-destructive">
                  {t("error-invalid-email")}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">{t("password")}</Label>
              <PasswordInput
                id="password"
                showPasswordLabel={t("show-password")}
                hidePasswordLabel={t("hide-password")}
                aria-invalid={!!errors.password}
                {...register("password")}
              />
              {errors.password && (
                <p className="text-xs text-destructive">
                  {t("error-password-too-short", { min: passwordMinLength() })}
                </p>
              )}
            </div>
            <SignupFieldInputs
              fields={signupFields}
              form={signupFieldsForm.form}
            />
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? t("signing-up") : t("sign-up-submit")}
            </Button>
            <p className="text-sm text-center text-muted-foreground">
              {t("have-account")}{" "}
              <Link href="/sign-in" className="text-primary underline">
                {t("sign-in-submit")}
              </Link>
            </p>
          </form>
          {slots?.methods && <MethodsSection>{slots.methods}</MethodsSection>}
          {slots?.footer}
        </AuthFormContextProvider>
      </CardContent>
    </Card>
  );
}
