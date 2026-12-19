import {
  socialProviderEnvNames,
  type AuthSettings,
  type GatoSocialProvider,
} from "@/shared/lib/modules/gato-config-auth";

function valueOf(env: Record<string, string | undefined>, name: string) {
  const value = env[name]?.trim();
  return value === "" ? undefined : value;
}

export function configuredSocialProviders(
  settings: AuthSettings,
  env: Record<string, string | undefined>,
): Array<{
  provider: GatoSocialProvider;
  clientId: string;
  clientSecret: string;
}> {
  return settings.socialProviders.flatMap((provider) => {
    const names = socialProviderEnvNames(provider.id);
    const clientId = valueOf(env, names.clientId);
    const clientSecret = valueOf(env, names.clientSecret);
    return clientId === undefined || clientSecret === undefined
      ? []
      : [{ provider, clientId, clientSecret }];
  });
}
