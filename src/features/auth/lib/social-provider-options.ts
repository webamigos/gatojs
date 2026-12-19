import gatoConfig from "@/gato.config";
import { env } from "@/env";
import {
  resolveAuthSettings,
  socialProviderEnvNames,
  TESTED_SOCIAL_PROVIDERS,
} from "@/shared/lib/modules/gato-config-auth";
import { configuredSocialProviders } from "@/shared/lib/auth/social-provider-credentials";

export interface SocialProviderOption {
  id: string;
  label: string;
}

function providerLabel(provider: { id: string; label?: string }): string {
  if (provider.label !== undefined) {
    return provider.label;
  }
  return Object.hasOwn(TESTED_SOCIAL_PROVIDERS, provider.id)
    ? TESTED_SOCIAL_PROVIDERS[
        provider.id as keyof typeof TESTED_SOCIAL_PROVIDERS
      ].label
    : provider.id;
}

// WHY: provider keys are not part of the parsed env schema, so a key missing there is read from the process.
function providerKeys(
  ids: readonly string[],
): Record<string, string | undefined> {
  const parsed = env as unknown as Record<string, string | undefined>;
  const names = ids.flatMap((id) =>
    Object.values(socialProviderEnvNames(id as never)),
  );
  return Object.fromEntries(
    names.map((name) => [name, parsed[name] ?? process.env[name]]),
  );
}

export function configuredSocialProviderOptions(): SocialProviderOption[] {
  const settings = resolveAuthSettings(gatoConfig);
  const keys = providerKeys(settings.socialProviders.map(({ id }) => id));
  return configuredSocialProviders(settings, keys).map(({ provider }) => ({
    id: provider.id,
    label: providerLabel(provider),
  }));
}
