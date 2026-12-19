"use client";

import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/routing";
import { useAuthErrorMessage } from "@/shared/hooks/use-auth-error-message";
import { authClient } from "@/shared/lib/auth/client";
import { safeNextPath } from "@/shared/lib/auth/safe-next-path";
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
import type { AuthFormSlots } from "./auth-form-slots";
import { MethodsSection } from "./methods-section";
import {
  useSocialErrorToast,
  type SocialErrorProp,
} from "./use-social-error-toast";

export interface SignInFormProps {
  next?: string;
  slots?: AuthFormSlots;
  signUpOpen?: boolean;
  error?: SocialErrorProp;
}

export function SignInForm({
  next,
  slots,
  signUpOpen,
  error,
}: SignInFormProps) {
  useSocialErrorToast(error);
  const router = useRouter();
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const authErrorMessage = useAuthErrorMessage();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
  });

  async function onSubmit(values: SignInValues) {
    try {
      const result = await authClient.signIn.email(values);

      if (result.error) {
        toast.error(authErrorMessage(result.error, t("error-sign-in")));
        return;
      }

      router.push(safeNextPath(next));
    } catch {
      toast.error(te("connection"));
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{t("sign-in-title")}</CardTitle>
        <CardDescription>{t("sign-in-description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {slots?.header}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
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
        {slots?.methods && <MethodsSection>{slots.methods}</MethodsSection>}
        {slots?.footer}
      </CardContent>
    </Card>
  );
}
