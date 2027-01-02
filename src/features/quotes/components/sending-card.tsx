"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { NewShareLink } from "@/features/share-links/components/new-share-link";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { closeLinksCommand } from "../services/commands/close-links-command";
import { createLinkCommand } from "../services/commands/create-link-command";
import { sendQuoteCommand } from "../services/commands/send-quote-command";
import { SectionCard } from "./section-card";
import { useQuotesAction } from "./use-quotes-action";

interface SendingCardProps {
  number: string;
  versionId: string;
  version: string;
  isSent: boolean;
}

export function SendingCard({
  number,
  versionId,
  version,
  isSent,
}: SendingCardProps) {
  const t = useTranslations("quotes");
  const router = useRouter();
  const { confirm, dialog: question } = useConfirmDialog();
  const { send, code, isBusy, dialog: serviceMode } = useQuotesAction();
  const [url, setUrl] = useState<string>();

  function show(made: { url: string } | undefined) {
    setUrl(made?.url);
    router.refresh();
  }

  async function sendQuote() {
    const isConfirmed = await confirm({
      title: t("send-title", { number }),
      description: t("send-description"),
      action: t("send"),
    });
    if (isConfirmed) {
      await send(sendQuoteCommand, { versionId, version }, show);
    }
  }

  async function stopLinks() {
    const isConfirmed = await confirm({
      title: t("links-stop-title"),
      description: t("links-stop-description"),
      action: t("links-stop"),
      destructive: true,
    });
    if (isConfirmed) {
      await send(closeLinksCommand, { versionId }, () => {
        setUrl(undefined);
        toast.success(t("links-stopped"));
        router.refresh();
      });
    }
  }

  return (
    <SectionCard title={t("section-sending")}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {isSent ? t("sent-hint") : t("send-hint")}
        </p>
        {url !== undefined && <NewShareLink key={url} url={url} />}
        <RecordChangedNotice code={code} onReload={router.refresh} />
        <div className="flex flex-wrap gap-2">
          {isSent ? (
            <>
              <BusyButton
                type="button"
                variant="outline"
                busy={isBusy}
                onClick={() =>
                  void send(createLinkCommand, { versionId }, show)
                }
              >
                {t("link-another")}
              </BusyButton>
              <BusyButton
                type="button"
                variant="outline"
                busy={isBusy}
                onClick={() => void stopLinks()}
              >
                {t("links-stop")}
              </BusyButton>
            </>
          ) : (
            <BusyButton
              type="button"
              busy={isBusy}
              onClick={() => void sendQuote()}
            >
              {t("send")}
            </BusyButton>
          )}
        </div>
      </div>
      {question}
      {serviceMode}
    </SectionCard>
  );
}
