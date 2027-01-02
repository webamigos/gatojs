"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { DayField } from "@/shared/components/fields/day-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import type {
  FollowUpChoices,
  FollowUpView,
} from "../contracts/follow-up.types";
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import { ContactsDialog } from "./contacts-dialog";
import type { EntryParties } from "./entry-form-values";
import {
  followUpValues,
  readFollowUp,
  type FollowUpFormValues,
  type WrongFields,
} from "./follow-up-form-values";
import { LabelledField } from "./labelled-field";
import { useContactsAction } from "./use-contacts-action";

interface FollowUpDialogProps {
  about: EntryParties;
  followUp?: FollowUpView;
  choices: FollowUpChoices;
  onChanged: () => void;
  onClose: () => void;
}

function asOption(named: { id: string; name: string } | null | undefined) {
  return named && { value: named.id, label: named.name };
}

export function FollowUpDialog({
  about,
  followUp,
  choices: { reasons, people, userId },
  onChanged,
  onClose,
}: FollowUpDialogProps) {
  const t = useTranslations("contacts");
  const timezone = useTimezone();
  const { send, code, isBusy, dialog } = useContactsAction();
  const [values, setValues] = useState(() =>
    followUpValues(
      followUp,
      people.some(({ value }) => value === userId) ? userId : null,
    ),
  );
  const [wrong, setWrong] = useState<WrongFields>(new Set());
  const change = (changed: Partial<FollowUpFormValues>) =>
    setValues((before) => ({ ...before, ...changed }));

  function save() {
    const { input, wrong: problems } = readFollowUp(values, followUp, timezone);
    setWrong(problems);
    if (problems.size > 0) {
      return;
    }
    const onSaved = () => {
      toast.success(t("follow-up-saved"));
      onChanged();
      onClose();
    };
    if (followUp === undefined) {
      const parties = { companyId: null, personId: null, ...about };
      void send(addFollowUpCommand, { ...parties, ...input }, onSaved);
    } else {
      const { id, version } = followUp;
      void send(updateFollowUpCommand, { id, version, ...input }, onSaved);
    }
  }

  return (
    <ContactsDialog
      title={
        followUp === undefined ? t("follow-up-new") : t("follow-up-change")
      }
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
      <LabelledField
        label={t("field-come-back-on")}
        required
        problem={wrong.has("dueOn") ? t("invalid-follow-up-day") : undefined}
      >
        {(control) => (
          <DayField
            {...control}
            value={values.dueOn}
            onChange={(dueOn) => change({ dueOn })}
            readOnly={isBusy}
          />
        )}
      </LabelledField>
      <LabelledField label={t("field-reason")}>
        {(control) => (
          <SearchableSelect
            {...control}
            value={values.reasonId}
            selected={asOption(followUp?.reason)}
            onChange={(reasonId) => change({ reasonId })}
            options={reasons}
            readOnly={isBusy}
          />
        )}
      </LabelledField>
      <LabelledField
        label={t("field-follow-up-note")}
        problem={wrong.has("note") ? t("invalid-follow-up-note") : undefined}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            value={values.note}
            readOnly={isBusy}
            onChange={(event) => change({ note: event.target.value })}
          />
        )}
      </LabelledField>
      <LabelledField label={t("field-assignee")}>
        {(control) => (
          <SearchableSelect
            {...control}
            value={values.assigneeId}
            selected={asOption(followUp?.assignee)}
            onChange={(assigneeId) => change({ assigneeId })}
            options={people}
            readOnly={isBusy}
          />
        )}
      </LabelledField>
    </ContactsDialog>
  );
}
