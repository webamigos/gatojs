import { defineComponentHandle } from "@/shared/lib/modules/component-overrides";
import type { ForgotPasswordFormProps } from "./components/forgot-password-form";
import type { ResetPasswordFormProps } from "./components/reset-password-form";
import type { SignInFormProps } from "./components/sign-in-form";
import type { SignUpFormProps } from "./components/sign-up-form";

declare module "@/shared/lib/modules/component-overrides" {
  interface ComponentHandleMap {
    "auth.sign-in-form": SignInFormProps;
    "auth.sign-up-form": SignUpFormProps;
    "auth.forgot-password-form": ForgotPasswordFormProps;
    "auth.reset-password-form": ResetPasswordFormProps;
  }
}

export const componentHandles = [
  defineComponentHandle("auth.sign-in-form"),
  defineComponentHandle("auth.sign-up-form"),
  defineComponentHandle("auth.forgot-password-form"),
  defineComponentHandle("auth.reset-password-form"),
];
