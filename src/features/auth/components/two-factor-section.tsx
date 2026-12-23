import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { twoFactorEnabled } from "@/shared/lib/app/two-factor-enabled";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getTwoFactorStateQuery } from "../services/queries/two-factor-state-query";
import { TwoFactorSettings } from "./two-factor-settings";

export async function TwoFactorSection(_props: {
  userId: string;
}): Promise<ReactNode> {
  if (!twoFactorEnabled()) {
    return null;
  }
  const { impersonatedBy } = await getOrgContext();
  const state = await getTwoFactorStateQuery();
  const t = await getTranslations("auth");

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("two-factor-title")}</CardTitle>
      </CardHeader>
      <CardContent>
        <TwoFactorSettings
          state={state}
          impersonating={impersonatedBy !== null}
        />
      </CardContent>
    </Card>
  );
}

export default TwoFactorSection;
