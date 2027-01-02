"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { DayField } from "@/shared/components/fields/day-field";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import type { FollowUpView } from "../contracts/follow-up.types";
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import { ContactsDialog } from "./contacts-dialog";
import { EntryKindField } from "./entry-kind-field";
import {
  NOTHING_TYPED,
  readDone,
  type DoneFormValues,
  type WrongFields,
} from "./follow-up-form-values";
import { LabelledField } from "./labelled-field";
import { useContactsAction } from "./use-contacts-action";

interface FollowUpDoneDialogProps {
  followUp: FollowUpView;
  onClosed: () => void;
  onChanged: () => void;
  onClose: () => void;
}

export function FollowUpDoneDialog({
  followUp: { id, version },
  onClosed,
  onChanged,
  onClose,
}: FollowUpDoneDialogProps) {
  const t = useTranslations("contacts");
  const timezone = useTimezone();
  const { send, code, isBusy, dialog } = useContactsAction();
  const [values, setValues] = useState(NOTHING_TYPED);
  const [wrong, setWrong] = useState<WrongFields>(new Set());
  const change = (changed: Partial<DoneFormValues>) =>
    setValues((before) => ({ ...before, ...changed }));

  function save() {
    const { input, wrong: problems } = readDone(values, timezone);
    setWrong(problems);
    if (problems.size === 0) {
      void send(closeFollowUpCommand, { id, version, ...input }, () => {
        toast.success(t("follow-up-done"));
        onClosed();
        onClose();
      });
    }
  }

  return (
    <ContactsDialog
      title={t("follow-up-done-title")}
      description={t("follow-up-done-description")}
      action={t("done")}
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={save}
      serviceModeDialog={dialog}
    >
      <RecordChangedNotice
        code={code}
        onReload={() => {
          onChanged();
          onClose();
        }}
      />
      <EntryKindField
        kind={values.kind}
        isLocked={isBusy}
        onChange={(kind) => change({ kind })}
      />
      <LabelledField
        label={t("field-entry-text")}
        problem={wrong.has("text") ? t("invalid-entry-text") : undefined}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={4}
            value={values.text}
            readOnly={isBusy}
            onChange={(event) => change({ text: event.target.value })}
          />
        )}
      </LabelledField>
      <LabelledField
        label={t("field-come-back-again-on")}
        problem={wrong.has("dueOn") ? t("invalid-follow-up-day") : undefined}
      >
        {(control) => (
          <DayField
            {...control}
            value={values.nextOn}
            onChange={(nextOn) => change({ nextOn })}
            readOnly={isBusy}
          />
        )}
      </LabelledField>
      <LabelledField
        label={t("field-next-note")}
        problem={wrong.has("note") ? t("invalid-follow-up-note") : undefined}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            value={values.nextNote}
            readOnly={isBusy}
            onChange={(event) => change({ nextNote: event.target.value })}
          />
        )}
      </LabelledField>
    </ContactsDialog>
  );
}
