import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { formatDateTime } from "@/shared/lib/timezone";
import type { ConnectedApp } from "../contracts/connect.types";
import { getMyConnections } from "../services/queries/my-connections-query";
import { DisconnectButton } from "./disconnect-button";

const TITLE_ID = "mcp-connected-apps";

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-1">
      <dt>{label}:</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}

export async function ConnectionsSection(): Promise<ReactNode> {
  const { timezone: timeZone } = await getOrgContext();
  const connections = await getMyConnections();
  const locale = await getLocale();
  const t = await getTranslations("mcp");
  const format = (date: Date) => formatDateTime(date, { timeZone, locale });

  function addressOf({ desktopApp, redirectHost }: ConnectedApp): string {
    if (desktopApp !== null) {
      return t("connections-address-desktop", { app: desktopApp });
    }
    return redirectHost ?? t("connections-several-addresses");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle
          id={TITLE_ID}
          tabIndex={-1}
          className="scroll-mt-20 outline-none"
        >
          {t("connections-title")}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {t(
            connections.length === 0
              ? "connections-empty"
              : "connections-description",
          )}
        </p>
        {passwordEnabled() && (
          <p className="text-sm text-muted-foreground">
            {t("connections-password-change")}
          </p>
        )}
      </CardHeader>
      {connections.length > 0 && (
        <CardContent>
          <ul className="divide-y rounded-md border">
            {connections.map((app) => (
              <li
                key={app.clientId}
                className="flex flex-col items-start justify-between gap-3 p-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium wrap-anywhere">
                    <bdi>{app.clientName ?? t("connections-unnamed")}</bdi>
                  </p>
                  <dl className="space-y-0.5 text-xs text-muted-foreground">
                    <Detail label={t("connections-address")}>
                      {addressOf(app)}
                    </Detail>
                    {app.scopes.includes("mcp:read") && (
                      <Detail label={t("consent-access")}>
                        {t("connections-access-read")}
                      </Detail>
                    )}
                    <Detail label={t("connections-connected-at")}>
                      {format(app.connectedAt)}
                    </Detail>
                    <Detail label={t("connections-last-used")}>
                      {app.lastUsedAt === null
                        ? t("connections-never-used")
                        : format(app.lastUsedAt)}
                    </Detail>
                  </dl>
                </div>
                <DisconnectButton
                  clientId={app.clientId}
                  appName={app.clientName ?? t("connections-unnamed")}
                  sectionTitleId={TITLE_ID}
                />
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}

export default ConnectionsSection;
