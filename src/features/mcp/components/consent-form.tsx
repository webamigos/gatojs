"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { authClient } from "@/shared/lib/auth/client";
import { InlineAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CardContent, CardDescription } from "@/components/ui/card";
import { BusyButton } from "@/shared/components/busy-button";
import type { ConsentDetails } from "../contracts/connect.types";
import { ConnectCard } from "./connect-card";
import { useConnectStep } from "./use-connect-step";

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium wrap-anywhere">{children}</dd>
    </div>
  );
}

// WHY: the pressed button is gone by then, so the text that replaces it takes over the focus.
function takeFocus(element: HTMLElement | null): void {
  element?.focus();
}

export function ConsentForm({
  clientName,
  redirectHost,
  desktopApp,
  runsOnThisComputer,
  organization,
  email,
}: ConsentDetails) {
  const t = useTranslations("mcp");
  const { locked, error, run, refusalText } = useConnectStep();
  const [allowing, setAllowing] = useState(false);
  const [finished, setFinished] = useState(false);

  async function sendAnswer(accept: boolean): Promise<string | null> {
    // WHY: the client type does not know organization_id, and only a variable may carry more fields.
    const body = accept
      ? { accept, organization_id: organization.id }
      : { accept };
    const answered = await authClient.oauth2.consent(body);
    return refusalText(answered.error);
  }

  async function answer(
    { currentTarget }: MouseEvent<HTMLElement>,
    accept: boolean,
  ): Promise<void> {
    setAllowing(accept);
    const accepted = await run(currentTarget, () => sendAnswer(accept));
    // WHY: a desktop app opens next to the browser, which stays on this page.
    setFinished(accepted && desktopApp !== null);
  }

  if (finished) {
    return (
      <ConnectCard title={t("consent-title")}>
        <CardContent>
          <p
            ref={takeFocus}
            role="status"
            tabIndex={-1}
            className="text-base font-medium outline-none"
          >
            {allowing
              ? t("consent-connected", { app: desktopApp ?? "" })
              : t("consent-not-connected")}
          </p>
        </CardContent>
      </ConnectCard>
    );
  }

  return (
    <ConnectCard
      title={t("consent-title")}
      description={
        <CardDescription className="wrap-anywhere">
          {clientName === null
            ? t("consent-unnamed")
            : t.rich("consent-claim", {
                name: clientName,
                app: (chunks) => <bdi>{chunks}</bdi>,
              })}
        </CardDescription>
      }
    >
      <CardContent className="space-y-4">
        {runsOnThisComputer && (
          <InlineAlert
            variant="warning"
            title={t("consent-own-computer")}
            className="text-foreground [&_p]:leading-snug [&_svg]:text-warning"
          />
        )}
        <dl className="space-y-3 text-sm">
          <Detail label={t("consent-access")}>
            {t("consent-access-read", { organization: organization.name })}
          </Detail>
          <Detail label={t("consent-host")}>
            {desktopApp === null
              ? t("consent-host-value", { host: redirectHost })
              : t("consent-host-desktop", { app: desktopApp })}
          </Detail>
          <Detail label={t("consent-account")}>{email}</Detail>
        </dl>
        {error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="space-y-2">
          <BusyButton
            type="button"
            className="w-full"
            busy={locked && allowing}
            disabled={locked}
            onClick={(event) => answer(event, true)}
          >
            {t("consent-allow")}
          </BusyButton>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={locked}
            onClick={(event) => answer(event, false)}
          >
            {t("consent-deny")}
          </Button>
        </div>
      </CardContent>
    </ConnectCard>
  );
}
