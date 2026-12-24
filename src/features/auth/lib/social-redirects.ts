import {
  localizedNextPath,
  withNextParam,
} from "@/shared/lib/auth/safe-next-path";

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

function errorPath(input: SocialCallbackInput): string {
  const provider = `provider=${encodeURIComponent(input.provider)}`;
  if (input.mode === "sign-in") {
    return withNextParam(`/sign-in?${provider}`, input.next);
  }
  return input.invitationId === undefined
    ? `/sign-up?${provider}`
    : `/sign-up?invitationId=${encodeURIComponent(input.invitationId)}&${provider}`;
}

export function socialCallbackUrls(input: SocialCallbackInput): {
  callbackURL: string;
  errorCallbackURL: string;
} {
  const { locale, defaultLocale } = input;
  return {
    callbackURL: localizedNextPath(
      input.next,
      withLocale("", locale, defaultLocale),
    ),
    errorCallbackURL: withLocale(errorPath(input), locale, defaultLocale),
  };
}
