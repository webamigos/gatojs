"use client";

import { useTranslations } from "next-intl";
import { FormProvider, useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { buttonVariants } from "@/components/ui/button-variants";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { PersonDetails } from "../contracts/person.types";
import { createPersonCommand } from "../services/commands/create-person-command";
import { updatePersonCommand } from "../services/commands/update-person-command";
import { CountryField, FormSection, TextField } from "./company-form-fields";
import {
  personFormValues,
  wrongPersonFields,
  type PersonFormValues,
} from "./person-form-values";
import { useContactsAction } from "./use-contacts-action";

interface OpenedFormProps {
  person?: PersonDetails;
  onReload: () => void;
  isReloading: boolean;
}

export const personResolver: Resolver<PersonFormValues> = (values) => {
  const wrong = wrongPersonFields(values);
  return wrong.length === 0
    ? { values, errors: {} }
    : {
        values: {},
        errors: Object.fromEntries(
          wrong.map((field) => [field, { type: "invalid" }]),
        ),
      };
};

export function PersonFields({ isLocked }: { isLocked: boolean }) {
  const t = useTranslations("contacts");
  return (
    <>
      <TextField<PersonFormValues>
        name="firstName"
        label={t("field-first-name")}
        isLocked={isLocked}
      />
      <TextField<PersonFormValues>
        name="lastName"
        label={t("field-last-name")}
        isLocked={isLocked}
      />
      <TextField<PersonFormValues>
        name="email"
        type="email"
        label={t("field-email")}
        isLocked={isLocked}
      />
      <TextField<PersonFormValues>
        name="phone"
        type="tel"
        label={t("field-phone")}
        isLocked={isLocked}
      />
    </>
  );
}

function AddressFields({ isLocked }: { isLocked: boolean }) {
  const t = useTranslations("contacts");
  return (
    <>
      <TextField<PersonFormValues>
        name="street"
        label={t("field-street")}
        isLocked={isLocked}
      />
      <TextField<PersonFormValues>
        name="postalCode"
        label={t("field-postal-code")}
        isLocked={isLocked}
      />
      <TextField<PersonFormValues>
        name="city"
        label={t("field-city")}
        isLocked={isLocked}
      />
      <CountryField isLocked={isLocked} />
    </>
  );
}

function OpenedForm({ person, onReload, isReloading }: OpenedFormProps) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const router = useRouter();
  const form = useForm<PersonFormValues>({
    resolver: personResolver,
    defaultValues: personFormValues(person),
  });
  const { send, code, dialog } = useContactsAction();
  const isBusy = form.formState.isSubmitting || isReloading;

  function save(values: PersonFormValues): Promise<void> {
    return person === undefined
      ? send(createPersonCommand, values, (created) => {
          toast.success(t("person-created"));
          router.push(
            created === undefined
              ? "/contacts/people"
              : `/contacts/people/${created.id}`,
          );
        })
      : send(
          updatePersonCommand,
          { id: person.id, version: person.version, ...values },
          () => {
            toast.success(t("person-saved"));
            onReload();
          },
        );
  }

  return (
    <FormProvider {...form}>
      <form
        method="post"
        noValidate
        className="space-y-6"
        onSubmit={form.handleSubmit(save)}
      >
        <FormSection title={t("section-person")}>
          <PersonFields isLocked={isBusy} />
        </FormSection>
        <FormSection title={t("section-address")}>
          <AddressFields isLocked={isBusy} />
        </FormSection>
        <RecordChangedNotice code={code} onReload={onReload} />
        <div className="flex flex-wrap items-center gap-2">
          <BusyButton type="submit" busy={isBusy}>
            {tc("save")}
          </BusyButton>
          {person === undefined && (
            <Link
              href="/contacts/people"
              className={buttonVariants({ variant: "outline" })}
            >
              {tc("cancel")}
            </Link>
          )}
        </div>
      </form>
      {dialog}
    </FormProvider>
  );
}

export function PersonForm({ person }: { person?: PersonDetails }) {
  const { record, reload, isReloading } = useReloadedRecord(person);
  return (
    <OpenedForm
      key={record?.version}
      person={record}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
