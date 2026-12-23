import type { BetterAuthPlugin } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";
import type { SendCoreMail } from "./email-verification";
import { createTwoFactorEventsPlugin } from "./two-factor-events-plugin";
import {
  twoFactorRulesPlugin,
  withOneAttemptAtATime,
} from "./two-factor-rules-plugin";

export const CLOSED_TWO_FACTOR_PATHS: readonly string[] = [
  "/two-factor/get-totp-uri",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
];

export function twoFactorPlugins(input: {
  settings: AuthSettings;
  issuer: string;
  send: SendCoreMail;
}): BetterAuthPlugin[] {
  if (!input.settings.twoFactorEnabled) {
    return [];
  }
  return [
    withOneAttemptAtATime(
      twoFactor({ issuer: input.issuer, skipVerificationOnEnable: false }),
    ),
    twoFactorRulesPlugin,
    createTwoFactorEventsPlugin(input.send),
  ];
}
