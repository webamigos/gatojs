import type { EnvSource, StartupIo } from "@gatojs/env";
import {
  authPlugins,
  gatoConfig,
  mailTransportDescriptors,
  moduleEnvSchemas,
  signupFieldDefinitions,
} from "@/server-registry.generated";
import type { AuthStartupCheckInput } from "@/shared/lib/auth/auth-startup-checks";
import { hasRequiredSignupField } from "@/shared/lib/auth/signup-field-validation";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";

export function startupCheckInput(
  source: EnvSource,
  io: StartupIo,
): AuthStartupCheckInput {
  const settings = resolveAuthSettings(gatoConfig);
  return {
    source,
    io,
    moduleSchemas: moduleEnvSchemas,
    options: {
      mailTransports: mailTransportDescriptors,
      socialProviderIds: settings.socialProviders.map(({ id }) => id),
    },
    settings,
    requiredSignupField: hasRequiredSignupField(signupFieldDefinitions),
    authPluginIds: (authPlugins as readonly { id: string }[]).map(
      ({ id }) => id,
    ),
  };
}
