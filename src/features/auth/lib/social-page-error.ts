import { socialErrorMessage, type SocialErrorMessage } from "./social-error";
import { configuredSocialProviderOptions } from "./social-provider-options";

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function socialErrorFromSearchParams(
  query: {
    error?: string | string[];
    provider?: string | string[];
  },
  passwordEnabled?: boolean,
): SocialErrorMessage | undefined {
  const error = firstValue(query.error);
  if (error === undefined) {
    return undefined;
  }
  return (
    socialErrorMessage({
      error,
      provider: firstValue(query.provider),
      providers: configuredSocialProviderOptions(),
      passwordEnabled,
    }) ?? undefined
  );
}
