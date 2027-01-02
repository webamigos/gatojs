"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import { linkPersonSchema } from "../contracts/person.schemas";
import type { CompanyPersonRow } from "../contracts/person.types";
import { linkPersonCommand } from "../services/commands/link-person-command";
import { ContactsDialog } from "./contacts-dialog";
import { JobTitleField } from "./job-title-field";
import { LabelledField } from "./labelled-field";
import { useContactsAction } from "./use-contacts-action";

interface LinkPersonDialogProps {
  companyId: string;
  person?: CompanyPersonRow;
  people: readonly CompanyPersonRow[];
  onClose: () => void;
}

const searchPeople = fetchOptions("/api/contacts/people/options");

export function LinkPersonDialog({
  companyId,
  person,
  people,
  onClose,
}: LinkPersonDialogProps) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, isBusy, dialog } = useContactsAction();
  const [personId, setPersonId] = useState(person?.id ?? null);
  const [jobTitle, setJobTitle] = useState(person?.jobTitle ?? "");
  const [wrong, setWrong] = useState<ReadonlySet<PropertyKey | undefined>>(
    new Set(),
  );

  const isLinked =
    person === undefined && people.some(({ id }) => id === personId);

  function save() {
    const input = { companyId, personId, jobTitle };
    const { error } = linkPersonSchema.safeParse(input);
    setWrong(new Set(error?.issues.map(({ path }) => path[0])));
    if (error === undefined && !isLinked) {
      void send(linkPersonCommand, input, () => {
        toast.success(t("person-linked"));
        router.refresh();
        onClose();
      });
    }
  }

  const wrongPerson = wrong.has("personId") ? "invalid-person" : undefined;
  const personProblem = isLinked ? "person-already-linked" : wrongPerson;

  return (
    <ContactsDialog
      title={
        person === undefined
          ? t("person-link")
          : t("job-title-of", { name: person.name ?? "" })
      }
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={save}
      serviceModeDialog={dialog}
    >
      {person === undefined && (
        <LabelledField
          label={t("field-person")}
          required
          problem={personProblem && t(personProblem)}
        >
          {(control) => (
            <SearchableSelect
              {...control}
              value={personId}
              onChange={setPersonId}
              search={searchPeople}
              readOnly={isBusy}
            />
          )}
        </LabelledField>
      )}
      <JobTitleField
        value={jobTitle}
        onChange={setJobTitle}
        isLocked={isBusy}
        isWrong={wrong.has("jobTitle")}
      />
    </ContactsDialog>
  );
}
