import type { BetterAuthOptions } from "better-auth";
import type {
  AuthSettings,
  GatoSocialProvider,
} from "@/shared/lib/modules/gato-config-auth";
import { normalizeProviderProfile } from "./provider-profile";
import type { configuredSocialProviders } from "./social-provider-credentials";

type SocialProviders = NonNullable<BetterAuthOptions["socialProviders"]>;

const DEFAULT_GOOGLE_PROMPT = "select_account";
const DEFAULT_MICROSOFT_TENANT = "common";
const PROFILE_IMAGE_KEYS = ["image", "picture", "avatar_url", "image_url"];

function profileImage(profile: Record<string, unknown>): unknown {
  const key = PROFILE_IMAGE_KEYS.find(
    (candidate) => typeof profile[candidate] === "string",
  );
  return key === undefined ? null : profile[key];
}

function mapProfileToUser(profile: Record<string, unknown>): {
  name: string;
  image: string | null;
} {
  const email = typeof profile.email === "string" ? profile.email : "";
  return normalizeProviderProfile({
    name: profile.name,
    email,
    image: profileImage(profile),
  });
}

function providerSpecificOptions(
  provider: GatoSocialProvider,
): Record<string, unknown> {
  if (provider.id === "google") {
    return {
      ...(provider.hostedDomain === undefined
        ? {}
        : { hd: provider.hostedDomain }),
      prompt: provider.prompt ?? DEFAULT_GOOGLE_PROMPT,
    };
  }
  if (provider.id === "microsoft") {
    return {
      tenantId: provider.tenantId ?? DEFAULT_MICROSOFT_TENANT,
      ...(provider.prompt === undefined ? {} : { prompt: provider.prompt }),
    };
  }
  return {};
}

export function buildSocialProviders(input: {
  settings: AuthSettings;
  credentials: ReturnType<typeof configuredSocialProviders>;
  requiredSignupField: boolean;
}): SocialProviders {
  const requireEmailVerification =
    input.settings.emailVerification === "required";
  const entries = input.credentials.map(
    ({ provider, clientId, clientSecret }) => [
      provider.id,
      {
        clientId,
        clientSecret,
        ...(provider.scopes === undefined
          ? {}
          : { scope: [...provider.scopes] }),
        ...(provider.disableSignUp === undefined
          ? {}
          : { disableSignUp: provider.disableSignUp }),
        disableImplicitSignUp: input.requiredSignupField,
        requireEmailVerification,
        ...providerSpecificOptions(provider),
        mapProfileToUser,
      },
    ],
  );
  return Object.fromEntries(entries) as SocialProviders;
}
