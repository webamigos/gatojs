"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { revokeShareLink } from "../services/commands/revoke-share-link";

interface CloseLinkButtonProps {
  id: string;
  link: string;
}

export function CloseLinkButton({ id, link }: CloseLinkButtonProps) {
  const t = useTranslations("share-links");
  const te = useTranslations("errors");
  const router = useRouter();
  const { confirm, dialog: question } = useConfirmDialog();
  const { run, dialog: serviceMode } = useServiceModeAction();
  const [isBusy, setIsBusy] = useState(false);

  async function close() {
    const isConfirmed = await confirm({
      title: t("close-title"),
      description: t("close-description"),
      action: t("close"),
      destructive: true,
    });
    if (!isConfirmed) {
      return;
    }
    setIsBusy(true);
    try {
      const result = await run(revokeShareLink, { id });
      if (result?.success) {
        toast.success(t("link-closed"));
        router.refresh();
      } else if (result !== null) {
        toast.error(result.error ?? te("generic"));
      }
    } catch {
      toast.error(te("connection"));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <>
      <BusyButton
        type="button"
        variant="outline"
        size="sm"
        busy={isBusy}
        aria-label={t("close-of", { link })}
        onClick={() => void close()}
      >
        {t("close")}
      </BusyButton>
      {question}
      {serviceMode}
    </>
  );
}
