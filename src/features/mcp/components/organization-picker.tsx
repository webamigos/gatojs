"use client";

import { useTranslations } from "next-intl";
import { authClient } from "@/shared/lib/auth/client";
import { Button } from "@/components/ui/button";
import { CardContent, CardDescription } from "@/components/ui/card";
import type { PickerDetails } from "../contracts/connect.types";
import { chooseOrganizationCommand } from "../services/commands/choose-organization-command";
import { ConnectCard } from "./connect-card";
import { GoToAppLink } from "./go-to-app-link";
import { useConnectStep } from "./use-connect-step";

export interface OrganizationPickerProps extends PickerDetails {
  oauthQuery: string;
}

export function OrganizationPicker({
  clientName,
  organizations,
  oauthQuery,
}: OrganizationPickerProps) {
  const t = useTranslations("mcp");
  const { locked, error, run, refusalText } = useConnectStep();

  async function choose(organizationId: string): Promise<string | null> {
    const chosen = await chooseOrganizationCommand({
      oauthQuery,
      organizationId,
    });
    if (!chosen.success) {
      return chosen.error ?? t("errors.connect-failed");
    }
    const continued = await authClient.oauth2.continue({ postLogin: true });
    return refusalText(continued.error);
  }

  return (
    <ConnectCard
      title={t("picker-title")}
      description={
        <CardDescription className="wrap-anywhere">
          {clientName === null
            ? t("picker-unnamed")
            : t.rich("picker-claim", {
                name: clientName,
                app: (chunks) => <bdi>{chunks}</bdi>,
              })}
        </CardDescription>
      }
    >
      <CardContent className="space-y-4">
        {error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <ul className="space-y-2">
          {organizations.map(({ id, name, mayConnect }) => (
            <li key={id} className="space-y-1">
              <Button
                type="button"
                variant="outline"
                className="h-auto min-h-10 w-full justify-start py-2 text-left whitespace-normal wrap-anywhere"
                disabled={locked || !mayConnect}
                onClick={({ currentTarget }) =>
                  run(currentTarget, () => choose(id))
                }
              >
                {name}
              </Button>
              {!mayConnect && (
                <p className="text-xs text-muted-foreground">
                  {t("picker-not-allowed")}
                </p>
              )}
            </li>
          ))}
        </ul>
        {organizations.every(({ mayConnect }) => !mayConnect) && (
          <GoToAppLink />
        )}
      </CardContent>
    </ConnectCard>
  );
}
