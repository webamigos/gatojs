"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { BusyButton } from "@/shared/components/busy-button";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { rowControlProps } from "@/shared/hooks/use-row-focus";
import type { ArchiveReasonRule } from "@/shared/lib/archive/archive-reason";
import { ArchiveReasonDialog } from "./archive-reason-dialog";
import {
  useArchiveAction,
  type ArchiveActionProps,
  type ArchiveActionResult,
} from "./use-archive-action";

interface ArchiveButtonProps extends ArchiveActionProps {
  description?: string;
  reason?: ArchiveReasonRule;
}

interface AskedReason {
  opening: number;
  recordId: string;
  description: string;
  rule: ArchiveReasonRule;
}

const REFUSALS_WITHOUT_RETRY: ReadonlySet<string | undefined> = new Set([
  "core.already-archived",
  "core.record-not-found",
  "core.denied",
  "core.impersonation-blocked",
]);

export function ArchiveButton({
  action,
  recordId,
  recordLabel,
  description,
  reason: rule,
  onChanged,
}: ArchiveButtonProps) {
  const t = useTranslations("archive");
  const [asked, setAsked] = useState<AskedReason | null>(null);
  const [reasonOpen, setReasonOpen] = useState(false);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const {
    buttonRef,
    sending,
    busy,
    send,
    dialog: serviceModeDialog,
  } = useArchiveAction({
    action,
    recordId,
    onChanged,
    successMessage: t("toast-archived"),
    onResult: closeUnlessRetryHelps,
  });
  const effect = description ?? t("confirm-description");

  function closeUnlessRetryHelps(result: ArchiveActionResult): void {
    if (result.success || REFUSALS_WITHOUT_RETRY.has(result.code)) {
      setReasonOpen(false);
    }
  }

  async function ask(): Promise<void> {
    if (rule !== undefined) {
      setAsked({
        opening: (asked?.opening ?? 0) + 1,
        recordId,
        description: effect,
        rule,
      });
      setReasonOpen(true);
      return;
    }
    const confirmed = await confirm({
      title: t("confirm-title"),
      description: effect,
      action: t("archive"),
    });
    if (confirmed) {
      await send({ recordId });
    }
  }

  return (
    <>
      <BusyButton
        {...rowControlProps("archive", recordId)}
        ref={buttonRef}
        type="button"
        variant="outline"
        busy={busy}
        aria-label={recordLabel && t("archive-of", { record: recordLabel })}
        onClick={() => void ask()}
      >
        {t("archive")}
      </BusyButton>
      {asked !== null && (
        <ArchiveReasonDialog
          key={asked.opening}
          rule={asked.rule}
          description={asked.description}
          open={reasonOpen}
          busy={sending}
          archiveButton={buttonRef}
          onClose={() => setReasonOpen(false)}
          onConfirm={(reason) =>
            send({
              recordId: asked.recordId,
              ...(reason !== null && { reason }),
            })
          }
        />
      )}
      {confirmDialog}
      {serviceModeDialog}
    </>
  );
}
