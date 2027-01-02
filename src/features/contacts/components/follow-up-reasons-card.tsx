"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BusyButton } from "@/shared/components/busy-button";
import { rowControlProps, useRowFocus } from "@/shared/hooks/use-row-focus";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/routing";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { saveFollowUpReasonSchema } from "../contracts/follow-up.schemas";
import type { FollowUpReasonRow } from "../contracts/follow-up.types";
import { addFollowUpReasonsCommand } from "../services/commands/add-follow-up-reasons-command";
import { deleteFollowUpReasonCommand } from "../services/commands/delete-follow-up-reason-command";
import { saveFollowUpReasonCommand } from "../services/commands/save-follow-up-reason-command";
import { ContactsDialog } from "./contacts-dialog";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useContactsAction } from "./use-contacts-action";

const USUAL_REASONS = [
  "reason-quote-sent",
  "reason-no-answer",
  "reason-asked-later",
  "reason-decision",
] as const;

interface FollowUpReasonsCardProps {
  reasons: readonly FollowUpReasonRow[];
  canManage: boolean;
}

function ReasonDialog({
  reason,
  onClose,
}: {
  reason?: FollowUpReasonRow;
  onClose: () => void;
}) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, isBusy, dialog } = useContactsAction();
  const [name, setName] = useState(reason?.name ?? "");
  const [isRefused, setIsRefused] = useState(false);

  function save() {
    const input = { id: reason?.id, name };
    const isWrong = !saveFollowUpReasonSchema.safeParse(input).success;
    setIsRefused(isWrong);
    if (!isWrong) {
      void send(saveFollowUpReasonCommand, input, () => {
        toast.success(t("reason-saved"));
        router.refresh();
        onClose();
      });
    }
  }

  return (
    <ContactsDialog
      title={reason === undefined ? t("reason-new") : t("reason-change")}
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={save}
      serviceModeDialog={dialog}
    >
      <LabelledField
        label={t("field-name")}
        required
        problem={isRefused ? t("invalid-reason-name") : undefined}
      >
        {(control) => (
          <Input
            {...control}
            autoComplete="off"
            value={name}
            readOnly={isBusy}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </LabelledField>
    </ContactsDialog>
  );
}

export function FollowUpReasonsCard({
  reasons,
  canManage,
}: FollowUpReasonsCardProps) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, isBusy, dialog } = useContactsAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [opened, setOpened] = useState<{ reason?: FollowUpReasonRow } | null>(
    null,
  );

  const ids = useMemo(() => reasons.map(({ id }) => id), [reasons]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);

  async function addUsual(): Promise<void> {
    const names = USUAL_REASONS.map((key) => t(key));
    await send(addFollowUpReasonsCommand, { names }, () => {
      toast.success(t("reasons-added"));
      router.refresh();
    });
  }

  async function remove({ id, name }: FollowUpReasonRow): Promise<void> {
    const isSure = await confirm({
      title: t("reason-delete-title", { name }),
      action: t("delete"),
      destructive: true,
    });
    if (isSure) {
      rowMayLeave(id, "remove");
      await send(deleteFollowUpReasonCommand, { id }, () => {
        toast.success(t("reason-deleted"));
        router.refresh();
      });
    }
  }

  return (
    <SectionCard
      title={t("reasons-list")}
      action={
        canManage && (
          <Button type="button" variant="outline" onClick={() => setOpened({})}>
            {t("reasons-add")}
          </Button>
        )
      }
    >
      <div ref={regionRef} tabIndex={-1} className="outline-none">
        {reasons.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("reasons-empty")}
            </p>
            {canManage && (
              <BusyButton
                type="button"
                variant="outline"
                busy={isBusy}
                onClick={() => void addUsual()}
              >
                {t("reasons-add-usual")}
              </BusyButton>
            )}
          </div>
        ) : (
          <ul className="divide-y" aria-label={t("reasons-list")}>
            {reasons.map((reason) => (
              <li
                key={reason.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium wrap-anywhere">{reason.name}</p>
                  {reason.isUsed && (
                    <p className="text-sm text-muted-foreground">
                      {t("reason-used")}
                    </p>
                  )}
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={t("action-of", {
                        action: t("change"),
                        name: reason.name,
                      })}
                      onClick={() => setOpened({ reason })}
                    >
                      {t("change")}
                    </Button>
                    {!reason.isUsed && (
                      <BusyButton
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        {...rowControlProps("remove", reason.id)}
                        aria-label={t("action-of", {
                          action: t("delete"),
                          name: reason.name,
                        })}
                        onClick={() => void remove(reason)}
                      >
                        {t("delete")}
                      </BusyButton>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {opened !== null && (
        <ReasonDialog reason={opened.reason} onClose={() => setOpened(null)} />
      )}
      {confirmDialog}
      {dialog}
    </SectionCard>
  );
}
