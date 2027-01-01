"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BusyButton } from "@/shared/components/busy-button";
import { rowControlProps, useRowFocus } from "@/shared/hooks/use-row-focus";
import { Input } from "@/components/ui/input";
import { Link, useRouter } from "@/i18n/routing";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { saveGroupSchema } from "../contracts/group.schemas";
import type { GroupRow } from "../contracts/group.types";
import { deleteGroupCommand } from "../services/commands/delete-group-command";
import { saveGroupCommand } from "../services/commands/save-group-command";
import { ContactsDialog } from "./contacts-dialog";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useContactsAction } from "./use-contacts-action";

interface GroupsCardProps {
  groups: readonly GroupRow[];
  canManage: boolean;
}

function GroupDialog({
  group,
  onClose,
}: {
  group?: GroupRow;
  onClose: () => void;
}) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, isBusy, dialog } = useContactsAction();
  const [name, setName] = useState(group?.name ?? "");
  const [isRefused, setIsRefused] = useState(false);

  function save() {
    const input = { id: group?.id, name };
    const isWrong = !saveGroupSchema.safeParse(input).success;
    setIsRefused(isWrong);
    if (!isWrong) {
      void send(saveGroupCommand, input, () => {
        toast.success(t("group-saved"));
        router.refresh();
        onClose();
      });
    }
  }

  return (
    <ContactsDialog
      title={group === undefined ? t("group-new") : t("group-change")}
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={save}
      serviceModeDialog={dialog}
    >
      <LabelledField
        label={t("field-name")}
        required
        problem={isRefused ? t("invalid-group-name") : undefined}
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

export function GroupsCard({ groups, canManage }: GroupsCardProps) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, isBusy, dialog } = useContactsAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [opened, setOpened] = useState<{ group?: GroupRow } | null>(null);

  const ids = useMemo(() => groups.map(({ id }) => id), [groups]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);

  async function remove({ id, name }: GroupRow): Promise<void> {
    const isSure = await confirm({
      title: t("group-delete-title", { name }),
      action: t("delete"),
      destructive: true,
    });
    if (isSure) {
      rowMayLeave(id, "remove");
      await send(deleteGroupCommand, { id }, () => {
        toast.success(t("group-deleted"));
        router.refresh();
      });
    }
  }

  return (
    <SectionCard
      title={t("groups-list")}
      action={
        canManage && (
          <Button type="button" variant="outline" onClick={() => setOpened({})}>
            {t("groups-add")}
          </Button>
        )
      }
    >
      <div ref={regionRef} tabIndex={-1} className="outline-none">
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("groups-empty")}</p>
        ) : (
          <ul className="divide-y" aria-label={t("groups-list")}>
            {groups.map((group) => (
              <li
                key={group.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div className="min-w-0">
                  <Link
                    href={`/contacts/companies?groupId=${group.id}`}
                    className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                  >
                    {group.name}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {t("group-companies", { count: group.companyCount })}
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={t("action-of", {
                        action: t("change"),
                        name: group.name,
                      })}
                      onClick={() => setOpened({ group })}
                    >
                      {t("change")}
                    </Button>
                    {group.companyCount === 0 && (
                      <BusyButton
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        {...rowControlProps("remove", group.id)}
                        aria-label={t("action-of", {
                          action: t("delete"),
                          name: group.name,
                        })}
                        onClick={() => void remove(group)}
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
        <GroupDialog group={opened.group} onClose={() => setOpened(null)} />
      )}
      {confirmDialog}
      {dialog}
    </SectionCard>
  );
}
