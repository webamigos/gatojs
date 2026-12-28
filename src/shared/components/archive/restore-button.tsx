"use client";

import { useTranslations } from "next-intl";
import { BusyButton } from "@/shared/components/busy-button";
import { rowControlProps } from "@/shared/hooks/use-row-focus";
import {
  useArchiveAction,
  type ArchiveActionProps,
} from "./use-archive-action";

export function RestoreButton({
  action,
  recordId,
  recordLabel,
  onChanged,
}: ArchiveActionProps) {
  const t = useTranslations("archive");
  const { buttonRef, busy, send, dialog } = useArchiveAction({
    action,
    recordId,
    onChanged,
    successMessage: t("toast-restored"),
  });

  return (
    <>
      <BusyButton
        {...rowControlProps("archive", recordId)}
        ref={buttonRef}
        type="button"
        variant="outline"
        busy={busy}
        aria-label={recordLabel && t("restore-of", { record: recordLabel })}
        onClick={() => void send({ recordId })}
      >
        {t("restore")}
      </BusyButton>
      {dialog}
    </>
  );
}
