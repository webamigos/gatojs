"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { locales } from "@/i18n/locales.generated";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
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
import { SectionCard } from "./section-card";
import { useInquiriesAction } from "./use-inquiries-action";

interface FormEditorProps {
  form?: InquiryFormDetails;
}

interface OpenedEditorProps extends FormEditorProps {
  onReload: () => void;
  isReloading: boolean;
}

function startingFields(
  form: InquiryFormDetails | undefined,
  texts: Pick<FormFieldsInput, "consentText" | "locale">,
): FormFieldsInput {
  if (form === undefined) {
    return {
      title: "",
      introduction: "",
      nameField: "optional",
      phoneField: "optional",
      companyField: "optional",
      ...texts,
    };
  }
  const { title, introduction, consentText, locale } = form;
  const { nameField, phoneField, companyField } = form;
  return {
    title,
    introduction,
    consentText,
    locale,
    nameField,
    phoneField,
    companyField,
  };
}

function OpenedEditor({ form, onReload, isReloading }: OpenedEditorProps) {
  const t = useTranslations("inquiries");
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
      <RecordChangedNotice code={code} onReload={onReload} />
      <BusyButton type="submit" busy={isBusy}>
        {tc("save")}
      </BusyButton>
      {dialog}
    </form>
  );
}

export function FormEditor({ form }: FormEditorProps) {
  const { record, reload, isReloading } = useReloadedRecord(form);
  return (
    <OpenedEditor
      key={record?.version}
      form={record}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
