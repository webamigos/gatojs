import { EMAIL_VERIFIED_CALLBACK_PATH } from "@/shared/lib/app/email-verification";

export const EMAIL_VERIFICATION_EXPIRES_IN_SECONDS = 86400;

export function withVerifiedCallback(verifyUrl: string): string {
  const url = new URL(verifyUrl);
  url.searchParams.set("callbackURL", EMAIL_VERIFIED_CALLBACK_PATH);
  return url.toString();
}
