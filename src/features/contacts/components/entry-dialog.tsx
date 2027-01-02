"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DayField } from "@/shared/components/fields/day-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import type { EntryView } from "../contracts/entry.types";
import type { FollowUpChoices } from "../contracts/follow-up.types";
import { addEntryCommand } from "../services/commands/add-entry-command";
import { updateEntryCommand } from "../services/commands/update-entry-command";
import { ContactsDialog } from "./contacts-dialog";
import {
  entryValues,
  readEntry,
  type EntryFormValues,
  type EntryParties,
} from "./entry-form-values";
import { EntryKindField } from "./entry-kind-field";
import { LabelledField } from "./labelled-field";
import { useContactsAction } from "./use-contacts-action";

interface EntryDialogProps {
  about: EntryParties;
  choices: FollowUpChoices;
  entry?: EntryView;
  onChanged: () => void;
  onClose: () => void;
}

const searchPeople = fetchOptions("/api/contacts/people/options");
const searchCompanies = fetchOptions("/api/contacts/companies/options");

export function EntryDialog({
  about,
  choices,
  entry,
  onChanged,
  onClose,
}: EntryDialogProps) {
  const t = useTranslations("contacts");
  const timezone = useTimezone();
  const { send, code, isBusy, dialog } = useContactsAction();
  const [initial] = useState(() => entryValues(entry, about, timezone));
  const [values, setValues] = useState(initial);
  const [wrong, setWrong] = useState<ReadonlySet<PropertyKey | undefined>>(
    new Set(),
  );
  const change = (changed: Partial<EntryFormValues>) =>
    setValues((before) => ({ ...before, ...changed }));

  function save() {
    const { input, wrong: problems } = readEntry(values, initial, timezone);
    setWrong(problems);
    if (problems.size > 0) {
      return;
    }
    const onSaved = () => {
      toast.success(t("entry-saved"));
      onChanged();
      onClose();
    };
    if (entry === undefined) {
      void send(addEntryCommand, input, onSaved);
    } else {
      const { id, version } = entry;
      void send(updateEntryCommand, { id, version, ...input }, onSaved);
    }
  }

  const momentProblem = wrong.has("occurredAt")
    ? t("invalid-entry-moment")
    : undefined;
  const other =
    "companyId" in about
      ? {
          label: t("field-person"),
          value: values.personId,
          saved: entry?.person,
          search: searchPeople,
          choose: (personId: string | null) => change({ personId }),
        }
      : {
          label: t("section-company"),
          value: values.companyId,
          saved: entry?.company,
          search: searchCompanies,
          choose: (companyId: string | null) => change({ companyId }),
        };

  return (
    <ContactsDialog
      title={entry === undefined ? t("entry-new") : t("entry-change")}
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
        required
        problem={wrong.has("text") ? t("invalid-entry-text") : undefined}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={5}
            value={values.text}
            readOnly={isBusy}
            onChange={(event) => change({ text: event.target.value })}
          />
        )}
      </LabelledField>
      <div className="grid gap-4 sm:grid-cols-2">
        <LabelledField
          label={t("field-entry-day")}
          required
          problem={momentProblem}
        >
          {(control) => (
            <DayField
              {...control}
              value={values.day}
              onChange={(day) => change({ day })}
              readOnly={isBusy}
            />
          )}
        </LabelledField>
        <LabelledField label={t("field-entry-time")} required>
          {(control) => (
            <Input
              {...control}
              type="time"
              value={values.time}
              readOnly={isBusy}
              onChange={(event) => change({ time: event.target.value })}
            />
          )}
        </LabelledField>
      </div>
      <LabelledField label={other.label}>
        {(control) => (
          <SearchableSelect
            {...control}
            value={other.value}
            selected={
              other.saved && { value: other.saved.id, label: other.saved.name }
            }
            onChange={other.choose}
            search={other.search}
            readOnly={isBusy}
          />
        )}
      </LabelledField>
      {entry === undefined && (
        <div className="grid gap-4 sm:grid-cols-2">
          <LabelledField
            label={t("field-come-back-on")}
            problem={
              wrong.has("followUp") ? t("invalid-follow-up-day") : undefined
            }
          >
            {(control) => (
              <DayField
                {...control}
                value={values.comeBackOn}
                onChange={(comeBackOn) => change({ comeBackOn })}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
          {values.comeBackOn !== "" && (
            <LabelledField label={t("field-reason")}>
              {(control) => (
                <SearchableSelect
                  {...control}
                  value={values.reasonId}
                  onChange={(reasonId) => change({ reasonId })}
                  options={choices.reasons}
                  readOnly={isBusy}
                />
              )}
            </LabelledField>
          )}
        </div>
      )}
    </ContactsDialog>
  );
}
