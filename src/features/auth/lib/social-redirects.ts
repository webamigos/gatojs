import { safeNextPath } from "@/shared/lib/auth/safe-next-path";

interface SocialCallbackInput {
  mode: "sign-in" | "sign-up";
  locale: string;
  defaultLocale: string;
  next?: string;
  invitationId?: string;
  provider: string;
}

function withLocale(
  path: string,
  locale: string,
  defaultLocale: string,
): string {
  return locale === defaultLocale ? path : `/${locale}${path}`;
}

function errorQuery(input: SocialCallbackInput): string {
  const provider = `provider=${encodeURIComponent(input.provider)}`;
  if (input.mode === "sign-in" || input.invitationId === undefined) {
    return provider;
  }
  return `invitationId=${encodeURIComponent(input.invitationId)}&${provider}`;
}

export function socialCallbackUrls(input: SocialCallbackInput): {
  callbackURL: string;
  errorCallbackURL: string;
} {
  const { locale, defaultLocale } = input;
  return {
    callbackURL: withLocale(safeNextPath(input.next), locale, defaultLocale),
    errorCallbackURL: withLocale(
      `/${input.mode}?${errorQuery(input)}`,
      locale,
      defaultLocale,
    ),
  };
}
