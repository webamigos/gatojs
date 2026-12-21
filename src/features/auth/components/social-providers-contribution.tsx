import type { ReactNode } from "react";
import gatoConfig from "@/gato.config";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";
import { configuredSocialProviderOptions } from "../lib/social-provider-options";
import { SocialProviderButtons } from "./social-provider-buttons";

interface SocialProvidersContext {
  locale: string;
  mode: "sign-in" | "sign-up";
  invitationId?: string;
  next?: string;
}

export default async function SocialProvidersContribution(
  context: SocialProvidersContext,
): Promise<ReactNode> {
  const providers = configuredSocialProviderOptions();
  if (providers.length === 0) {
    return null;
  }
  return (
    <SocialProviderButtons
      providers={providers}
      mode={context.mode}
      locale={context.locale}
      invitationId={context.invitationId}
      next={context.next}
      passwordEnabled={resolveAuthSettings(gatoConfig).passwordEnabled}
    />
  );
}
