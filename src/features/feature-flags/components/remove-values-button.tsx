"use client";

import { useTranslations } from "next-intl";
import { BusyButton } from "@/shared/components/busy-button";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { removeFlagValuesCommand } from "../services/commands/remove-flag-values-command";
import { ChangeError } from "./change-error";
import { useFlagChange } from "./use-flag-change";

export function RemoveValuesButton({ flagKey }: { flagKey: string }) {
  const t = useTranslations("feature-flags");
  const { confirm, dialog: question } = useConfirmDialog();
  const { save, isSaving, error, dialog } = useFlagChange();

  async function remove() {
    const isConfirmed = await confirm({
      title: t("remove-question", { key: flagKey }),
      description: t("remove-warning"),
      action: t("remove-values"),
      destructive: true,
    });
    if (isConfirmed) {
      await save(removeFlagValuesCommand, { key: flagKey });
    }
  }

  return (
    <div className="space-y-1">
      <BusyButton variant="outline" size="sm" busy={isSaving} onClick={remove}>
        {t("remove-values")}
      </BusyButton>
      <ChangeError error={error} />
      {question}
      {dialog}
    </div>
  );
}
