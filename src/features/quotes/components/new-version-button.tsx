"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { createVersionCommand } from "../services/commands/create-version-command";
import { useQuotesAction } from "./use-quotes-action";

interface NewVersionButtonProps {
  quoteId: string;
  versionId: string;
}

export function NewVersionButton({
  quoteId,
  versionId,
}: NewVersionButtonProps) {
  const t = useTranslations("quotes");
  const router = useRouter();
  const { send, code, isBusy, dialog } = useQuotesAction();

  return (
    <>
      <BusyButton
        type="button"
        variant="outline"
        busy={isBusy}
        onClick={() =>
          void send(createVersionCommand, { versionId }, () => {
            toast.success(t("version-created"));
            router.push(`/quotes/${quoteId}`);
            router.refresh();
          })
        }
      >
        {t("version-new")}
      </BusyButton>
      <RecordChangedNotice code={code} onReload={router.refresh} />
      {dialog}
    </>
  );
}
