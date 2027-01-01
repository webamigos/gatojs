"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { linkPersonSchema } from "../contracts/person.schemas";
import { createPersonCommand } from "../services/commands/create-person-command";
import { ContactsDialog } from "./contacts-dialog";
import { JobTitleField } from "./job-title-field";
import { PersonFields, personResolver } from "./person-form";
import { personFormValues, type PersonFormValues } from "./person-form-values";
import { useContactsAction } from "./use-contacts-action";

interface NewPersonDialogProps {
  companyId: string;
  onClose: () => void;
}

export function NewPersonDialog({ companyId, onClose }: NewPersonDialogProps) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, isBusy, dialog } = useContactsAction();
  const form = useForm<PersonFormValues>({
    resolver: personResolver,
    defaultValues: personFormValues(undefined),
  });
  const [jobTitle, setJobTitle] = useState("");
  const [isJobTitleWrong, setIsJobTitleWrong] = useState(false);

  function save() {
    const isWrong =
      !linkPersonSchema.shape.jobTitle.safeParse(jobTitle).success;
    setIsJobTitleWrong(isWrong);
    void form.handleSubmit(async (values) => {
      if (!isWrong) {
        await send(
          createPersonCommand,
          { ...values, company: { id: companyId, jobTitle } },
          () => {
            toast.success(t("person-created"));
            router.refresh();
            onClose();
          },
        );
      }
    })();
  }

  return (
    <ContactsDialog
      title={t("person-new")}
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={save}
      serviceModeDialog={dialog}
    >
      <FormProvider {...form}>
        <PersonFields isLocked={isBusy} />
      </FormProvider>
      <JobTitleField
        value={jobTitle}
        onChange={setJobTitle}
        isLocked={isBusy}
        isWrong={isJobTitleWrong}
      />
    </ContactsDialog>
  );
}
