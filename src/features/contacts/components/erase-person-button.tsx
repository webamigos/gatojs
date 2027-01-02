"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/routing";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { ContactsDialog } from "./contacts-dialog";
import { LabelledField } from "./labelled-field";
import { useContactsAction } from "./use-contacts-action";

interface ErasePersonProps {
  personId: string;
  nameToType: string;
  entryCount: number;
}

function ErasePersonDialog({
  personId,
  nameToType,
  entryCount,
  onClose,
}: ErasePersonProps & { onClose: () => void }) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, isBusy, dialog } = useContactsAction();
  const [typedName, setTypedName] = useState("");
  const [isRefused, setIsRefused] = useState(false);

  function erase() {
    const isWrong = typedName.trim() !== nameToType;
    setIsRefused(isWrong);
    if (!isWrong) {
      void send(erasePersonCommand, { id: personId, typedName }, () => {
        toast.success(t("person-erased"));
        onClose();
        router.refresh();
      });
    }
  }

  return (
    <ContactsDialog
      title={t("erase-title")}
      description={`${t("erase-description")} ${t("erase-entries", { count: entryCount })} ${t("erase-follow-ups")}`}
      action={t("erase")}
      destructive
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={erase}
      serviceModeDialog={dialog}
    >
      <LabelledField
        label={t("erase-type", { name: nameToType })}
        required
        problem={isRefused ? t("erase-wrong-name") : undefined}
      >
        {(control) => (
          <Input
            {...control}
            autoComplete="off"
            value={typedName}
            readOnly={isBusy}
            onChange={(event) => setTypedName(event.target.value)}
          />
        )}
      </LabelledField>
    </ContactsDialog>
  );
}

export function ErasePersonButton(props: ErasePersonProps) {
  const t = useTranslations("contacts");
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="destructive"
        onClick={() => setIsOpen(true)}
      >
        {t("erase")}
      </Button>
      {isOpen && (
        <ErasePersonDialog {...props} onClose={() => setIsOpen(false)} />
      )}
    </>
  );
}
