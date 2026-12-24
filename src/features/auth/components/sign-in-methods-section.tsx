import type { ReactNode } from "react";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { twoFactorEnabled } from "@/shared/lib/app/two-factor-enabled";
import { auth } from "@/shared/lib/auth";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { configuredSocialProviders } from "@/shared/lib/auth/social-provider-credentials";
import { gatoConfig } from "@/server-registry.generated";
import {
  resolveAuthSettings,
  TESTED_SOCIAL_PROVIDERS,
} from "@/shared/lib/modules/gato-config-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getTwoFactorStateQuery } from "../services/queries/two-factor-state-query";
import { SignInMethodsList } from "./sign-in-methods-list";

const PASSWORD_PROVIDER_ID = "credential";

export async function SignInMethodsSection(_props: {
  userId: string;
}): Promise<ReactNode> {
  const context = await getOrgContext();
  const accounts = await auth.api.listUserAccounts({
    headers: await headers(),
  });
  const settings = resolveAuthSettings(gatoConfig);
  const t = await getTranslations("auth");

  const labelOf = (id: string): string =>
    settings.socialProviders.find((provider) => provider.id === id)?.label ??
    (id in TESTED_SOCIAL_PROVIDERS
      ? TESTED_SOCIAL_PROVIDERS[id as keyof typeof TESTED_SOCIAL_PROVIDERS]
          .label
      : id);

  const configured = configuredSocialProviders(settings, process.env).map(
    ({ provider }) => provider.id,
  );
  const linkedIds = new Set(accounts.map((account) => account.providerId));
  const available = configured
    .filter((id) => !linkedIds.has(id))
    .map((id) => ({ id, label: labelOf(id) }));
  const hasSocialAccount = accounts.some(
    (account) => account.providerId !== PASSWORD_PROVIDER_ID,
  );

  const magicLinkEnabled = settings.magicLink !== null;

  if (configured.length === 0 && !hasSocialAccount && !magicLinkEnabled) {
    return null;
  }

  const methods = accounts.map((account) => ({
    providerId: account.providerId,
    accountId: account.id,
    label:
      account.providerId === PASSWORD_PROVIDER_ID
        ? t("password-method")
        : labelOf(account.providerId),
  }));
  const secondFactorOn =
    twoFactorEnabled() && (await getTwoFactorStateQuery()).status === "on";
  const canConnect =
    context.userRole !== "superadmin" || settings.socialSignInForSuperadmin;

  const description =
    configured.length === 0
      ? t("sign-in-methods-description-no-providers")
      : t("sign-in-methods-description");

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("sign-in-methods-title")}</CardTitle>
        <p className="text-sm text-muted-foreground">{description}</p>
      </CardHeader>
      <CardContent>
        <SignInMethodsList
          methods={methods}
          available={available}
          canConnect={canConnect}
          impersonating={context.impersonatedBy !== null}
          passwordEnabled={settings.passwordEnabled}
          magicLinkEnabled={magicLinkEnabled}
          secondFactorOn={secondFactorOn}
        />
      </CardContent>
    </Card>
  );
}

export default SignInMethodsSection;
