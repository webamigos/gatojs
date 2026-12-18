"use client";

import { overridable } from "@/shared/lib/modules/overridable";
import { ForgotPasswordForm } from "./forgot-password-form";
import { ResetPasswordForm } from "./reset-password-form";
import { SignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";

export const OverridableSignInForm = overridable(
  "auth.sign-in-form",
  SignInForm,
);
export const OverridableSignUpForm = overridable(
  "auth.sign-up-form",
  SignUpForm,
);
export const OverridableForgotPasswordForm = overridable(
  "auth.forgot-password-form",
  ForgotPasswordForm,
);
export const OverridableResetPasswordForm = overridable(
  "auth.reset-password-form",
  ResetPasswordForm,
);
