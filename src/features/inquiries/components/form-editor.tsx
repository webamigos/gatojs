"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { FormHint } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { locales } from "@/i18n/locales.generated";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { SelectOption } from "@/shared/lib/options/select-option";
import {
  createFormSchema,
  FIELD_USES,
  formLocaleSchema,
  type FormFieldsInput,
} from "../contracts/form.schemas";
import type { InquiryFormDetails } from "../contracts/form.types";
import { createFormCommand } from "../services/commands/create-form-command";
import { updateFormCommand } from "../services/commands/update-form-command";
import { ChoiceField } from "./choice-field";
import { LabelledField } from "./labelled-field";
import { PeopleField } from "./people-field";
import { SectionCard } from "./section-card";
import { useInquiriesAction } from "./use-inquiries-action";

interface FormEditorProps {
  form?: InquiryFormDetails;
  members: readonly SelectOption[];
  currentUserId: string;
}

interface OpenedEditorProps extends Omit<FormEditorProps, "currentUserId"> {
  notifiedAtStart: string[];
  onReload: () => void;
  isReloading: boolean;
}

function startingFields(
  form: InquiryFormDetails | undefined,
  starting: Pick<FormFieldsInput, "consentText" | "locale" | "notifiedUserIds">,
): FormFieldsInput {
  if (form === undefined) {
    return {
      title: "",
      introduction: "",
      nameField: "optional",
      phoneField: "optional",
      companyField: "optional",
      isConfirmationOn: true,
      ...starting,
    };
  }
  const { title, introduction, consentText, locale } = form;
  const { nameField, phoneField, companyField } = form;
  const { isConfirmationOn, notifiedUserIds } = form;
  return {
    title,
    introduction,
    consentText,
    locale,
    nameField,
    phoneField,
    companyField,
    isConfirmationOn,
    notifiedUserIds,
  };
}

function OpenedEditor({
  form,
  members,
  notifiedAtStart,
  onReload,
  isReloading,
}: OpenedEditorProps) {
  const t = useTranslations("inquiries");
  const confirmationId = useId();
  const confirmationHintId = useId();
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const languages = new Intl.DisplayNames([locale], { type: "language" });
  const { send, code, isBusy: isSaving, dialog } = useInquiriesAction();
  const isBusy = isSaving || isReloading;
  const [fields, setFields] = useState(() =>
    startingFields(form, {
      consentText: t("consent-start"),
      locale: formLocaleSchema.parse(locale),
      notifiedUserIds: notifiedAtStart,
    }),
  );
  const [wrong, setWrong] = useState<ReadonlySet<unknown>>(new Set());

  function change(changed: Partial<FormFieldsInput>) {
    setFields((before) => ({ ...before, ...changed }));
  }

  function save() {
    const { error } = createFormSchema.safeParse(fields);
    setWrong(new Set(error?.issues.map(({ path }) => path[0])));
    if (error !== undefined) {
      return;
    }
    if (form === undefined) {
      void send(createFormCommand, fields, (added) => {
        toast.success(t("form-saved"));
        router.push(`/inquiries/forms/${added?.id ?? ""}`);
      });
      return;
    }
    const { id, version } = form;
    void send(updateFormCommand, { ...fields, id, version }, () => {
      toast.success(t("form-saved"));
      onReload();
    });
  }

  const askedFields = [
    { name: "nameField", label: t("field-name") },
    { name: "phoneField", label: t("field-phone") },
    { name: "companyField", label: t("field-company") },
  ] as const;

  return (
    <form
      method="post"
      noValidate
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isBusy) {
          save();
        }
      }}
    >
      <SectionCard title={t("section-texts")}>
        <div className="space-y-4">
          <LabelledField
            label={t("field-title")}
            required
            hint={t("title-hint")}
            problem={wrong.has("title") ? t("invalid-title") : undefined}
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                value={fields.title}
                onChange={({ target }) => change({ title: target.value })}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("field-introduction")}
            problem={
              wrong.has("introduction") ? t("invalid-long-text") : undefined
            }
          >
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                value={fields.introduction ?? ""}
                onChange={({ target }) =>
                  change({ introduction: target.value })
                }
                readOnly={isBusy}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("field-consent-text")}
            hint={t("consent-hint")}
            problem={
              wrong.has("consentText") ? t("invalid-long-text") : undefined
            }
          >
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                value={fields.consentText ?? ""}
                onChange={({ target }) => change({ consentText: target.value })}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
          <ChoiceField
            label={t("field-locale")}
            hint={t("locale-hint")}
            value={fields.locale}
            choices={locales}
            nameOf={(choice) => languages.of(choice) ?? choice}
            isLocked={isBusy}
            onChange={(chosen) => change({ locale: chosen })}
          />
        </div>
      </SectionCard>
      <SectionCard title={t("section-fields")}>
        <p className="mb-4 text-sm text-muted-foreground">
          {t("fields-always")}
        </p>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {askedFields.map(({ name, label }) => (
            <ChoiceField
              key={name}
              label={label}
              value={fields[name]}
              choices={FIELD_USES}
              nameOf={(use) => t(`use-${use}`)}
              isLocked={isBusy}
              onChange={(use) => change({ [name]: use })}
            />
          ))}
        </div>
      </SectionCard>
      <SectionCard title={t("section-mails")}>
        <div className="space-y-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Switch
                id={confirmationId}
                aria-describedby={confirmationHintId}
                checked={fields.isConfirmationOn}
                onCheckedChange={(isConfirmationOn) =>
                  change({ isConfirmationOn })
                }
                readOnly={isBusy}
              />
              <Label htmlFor={confirmationId}>{t("field-confirmation")}</Label>
            </div>
            <FormHint id={confirmationHintId}>
              {t("confirmation-hint")}
            </FormHint>
          </div>
          <PeopleField
            members={members}
            value={fields.notifiedUserIds}
            isLocked={isBusy}
            problem={
              wrong.has("notifiedUserIds") ? t("invalid-notified") : undefined
            }
            onChange={(notifiedUserIds) => change({ notifiedUserIds })}
          />
        </div>
      </SectionCard>
      <RecordChangedNotice code={code} onReload={onReload} />
      <BusyButton type="submit" busy={isBusy}>
        {tc("save")}
      </BusyButton>
      {dialog}
    </form>
  );
}

export function FormEditor({ form, members, currentUserId }: FormEditorProps) {
  const { record, reload, isReloading } = useReloadedRecord(form);
  // WHY: in service mode the person who adds a form does not belong to the organization.
  const notifiedAtStart = members
    .map(({ value }) => value)
    .filter((id) => id === currentUserId);
  return (
    <OpenedEditor
      key={record?.version}
      form={record}
      members={members}
      notifiedAtStart={notifiedAtStart}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
