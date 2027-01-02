"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusyButton } from "@/shared/components/busy-button";
import { rowControlProps, useRowFocus } from "@/shared/hooks/use-row-focus";
import { Link, useRouter } from "@/i18n/routing";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import type { CompanyPersonRow } from "../contracts/person.types";
import { setPrimaryPersonCommand } from "../services/commands/set-primary-person-command";
import { unlinkPersonCommand } from "../services/commands/unlink-person-command";
import { LinkPersonDialog } from "./link-person-dialog";
import { NewPersonDialog } from "./new-person-dialog";
import { SectionCard } from "./section-card";
import { useContactsAction } from "./use-contacts-action";

interface CompanyPeopleProps {
  companyId: string;
  people: readonly CompanyPersonRow[];
  canEdit: boolean;
}

type OpenedDialog = "new" | { person?: CompanyPersonRow };

export function CompanyPeople({
  companyId,
  people,
  canEdit,
}: CompanyPeopleProps) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, isBusy, dialog } = useContactsAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [opened, setOpened] = useState<OpenedDialog | null>(null);
  const ids = useMemo(() => people.map(({ id }) => id), [people]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);
  const close = () => setOpened(null);

  function choosePrimary({ id, isPrimary }: CompanyPersonRow): Promise<void> {
    return send(
      setPrimaryPersonCommand,
      { companyId, personId: isPrimary ? null : id },
      () => {
        toast.success(t("main-person-saved"));
        router.refresh();
      },
    );
  }

  async function unlink({ id, name }: CompanyPersonRow): Promise<void> {
    const isSure = await confirm({
      title: t("person-unlink-title", { name: name ?? "" }),
      description: t("person-unlink-description"),
      action: t("unlink"),
    });
    if (isSure) {
      rowMayLeave(id, "remove");
      await send(unlinkPersonCommand, { companyId, personId: id }, () => {
        toast.success(t("person-unlinked"));
        router.refresh();
      });
    }
  }

  return (
    <SectionCard
      title={t("people-title")}
      action={
        canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpened({})}
            >
              {t("person-link")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpened("new")}
            >
              {t("people-add")}
            </Button>
          </div>
        )
      }
    >
      <div ref={regionRef} tabIndex={-1} className="outline-none">
        {people.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("company-people-empty")}
          </p>
        ) : (
          <ul className="divide-y" aria-label={t("people-title")}>
            {people.map((person) => (
              <CompanyPerson
                key={person.id}
                person={person}
                isLocked={isBusy}
                canEdit={canEdit}
                onPrimary={() => void choosePrimary(person)}
                onChange={() => setOpened({ person })}
                onUnlink={() => void unlink(person)}
              />
            ))}
          </ul>
        )}
      </div>
      {opened === "new" && (
        <NewPersonDialog companyId={companyId} onClose={close} />
      )}
      {opened !== null && opened !== "new" && (
        <LinkPersonDialog
          companyId={companyId}
          person={opened.person}
          people={people}
          onClose={close}
        />
      )}
      {confirmDialog}
      {dialog}
    </SectionCard>
  );
}

interface CompanyPersonProps {
  person: CompanyPersonRow;
  isLocked: boolean;
  canEdit: boolean;
  onPrimary: () => void;
  onChange: () => void;
  onUnlink: () => void;
}

function CompanyPerson({
  person: { id, name, jobTitle, email, phone, isPrimary },
  isLocked,
  canEdit,
  onPrimary,
  onChange,
  onUnlink,
}: CompanyPersonProps) {
  const t = useTranslations("contacts");
  const label = name ?? "";
  const actions = [
    {
      text: isPrimary ? t("main-person-clear") : t("main-person-set"),
      onClick: onPrimary,
    },
    { text: t("field-job-title"), onClick: onChange },
    { text: t("unlink"), onClick: onUnlink, ...rowControlProps("remove", id) },
  ];
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/contacts/people/${id}`}
            className="font-medium wrap-anywhere underline-offset-4 hover:underline"
          >
            {label}
          </Link>
          {isPrimary && <Badge variant="secondary">{t("main-person")}</Badge>}
        </div>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {[jobTitle, email, phone].filter(Boolean).join(" · ") ||
            t("not-given")}
        </p>
      </div>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          {actions.map(({ text, ...props }) => (
            <BusyButton
              key={text}
              type="button"
              variant="outline"
              size="sm"
              disabled={isLocked}
              aria-label={t("action-of", { action: text, name: label })}
              {...props}
            >
              {text}
            </BusyButton>
          ))}
        </div>
      )}
    </li>
  );
}
