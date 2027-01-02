"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FormProvider, useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { buttonVariants } from "@/components/ui/button-variants";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { OperationResult } from "@/shared/types/common";
import type { CompanyDetails } from "../contracts/company.types";
import { createCompanyCommand } from "../services/commands/create-company-command";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import {
  CountryField,
  FormSection,
  GroupField,
  OwnerField,
  TextField,
} from "./company-form-fields";
import {
  companyFormValues,
  companyInput,
  wrongCompanyFields,
  type CompanyFormValues,
} from "./company-form-values";

interface CompanyFormProps {
  company?: CompanyDetails;
  owners: readonly SelectOption[];
  groups: readonly SelectOption[];
}

interface OpenedFormProps extends CompanyFormProps {
  onReload: () => void;
  isReloading: boolean;
}

const resolver: Resolver<CompanyFormValues> = (values) => {
  const wrong = wrongCompanyFields(values);
  return wrong.length === 0
    ? { values, errors: {} }
    : {
        values: {},
        errors: Object.fromEntries(
          wrong.map((field) => [field, { type: "invalid" }]),
        ),
      };
};

function useSaveCompany(company: CompanyDetails | undefined) {
  const t = useTranslations("contacts");
  const te = useTranslations("errors");
  const router = useRouter();
  const { run, dialog } = useServiceModeAction();
  const [code, setCode] = useState<string>();

  function refuse({ code: refused, error }: OperationResult<unknown>) {
    setCode(refused);
    if (refused !== "core.record-changed") {
      toast.error(error ?? te("generic"));
    }
  }

  async function add(values: CompanyFormValues) {
    const result = await run(createCompanyCommand, companyInput(values));
    if (result === null) {
      return;
    }
    if (!result.success || result.data === undefined) {
      refuse(result);
      return;
    }
    toast.success(t("company-created"));
    router.push(`/contacts/companies/${result.data.id}`);
  }

  async function change(
    { id, version }: CompanyDetails,
    values: CompanyFormValues,
    onSaved: () => void,
  ) {
    const result = await run(updateCompanyCommand, {
      id,
      version,
      ...companyInput(values),
    });
    if (result === null) {
      return;
    }
    if (!result.success) {
      refuse(result);
      return;
    }
    toast.success(t("company-saved"));
    onSaved();
  }

  async function save(values: CompanyFormValues, onSaved: () => void) {
    setCode(undefined);
    try {
      await (company === undefined
        ? add(values)
        : change(company, values, onSaved));
    } catch {
      toast.error(te("connection"));
    }
  }

  return { save, code, dialog };
}

function OpenedForm({
  company,
  owners,
  groups,
  onReload,
  isReloading,
}: OpenedFormProps) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const form = useForm<CompanyFormValues>({
    resolver,
    defaultValues: companyFormValues(company),
  });
  const { save, code, dialog } = useSaveCompany(company);
  const isBusy = form.formState.isSubmitting || isReloading;

  return (
    <FormProvider {...form}>
      <form
        method="post"
        noValidate
        className="space-y-6"
        onSubmit={form.handleSubmit((values) => save(values, onReload))}
      >
        <FormSection title={t("section-company")}>
          <TextField
            name="name"
            label={t("field-name")}
            required
            isLocked={isBusy}
          />
          <TextField
            name="identifierValue"
            label={t("field-identifier")}
            isLocked={isBusy}
          />
          <CountryField isLocked={isBusy} />
          <GroupField
            groups={groups}
            group={company?.group ?? null}
            isLocked={isBusy}
          />
          <OwnerField
            owners={owners}
            owner={company?.owner ?? null}
            isLocked={isBusy}
          />
        </FormSection>
        <FormSection title={t("section-address")}>
          <TextField
            name="street"
            label={t("field-street")}
            isLocked={isBusy}
          />
          <TextField
            name="postalCode"
            label={t("field-postal-code")}
            isLocked={isBusy}
          />
          <TextField name="city" label={t("field-city")} isLocked={isBusy} />
        </FormSection>
        <FormSection title={t("section-contact")}>
          <TextField
            name="email"
            type="email"
            label={t("field-email")}
            isLocked={isBusy}
          />
          <TextField
            name="phone"
            type="tel"
            label={t("field-phone")}
            isLocked={isBusy}
          />
          <TextField
            name="website"
            label={t("field-website")}
            isLocked={isBusy}
          />
        </FormSection>
        <RecordChangedNotice code={code} onReload={onReload} />
        <div className="flex flex-wrap items-center gap-2">
          <BusyButton type="submit" busy={isBusy}>
            {tc("save")}
          </BusyButton>
          {company === undefined && (
            <Link
              href="/contacts/companies"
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

export function CompanyForm({ company, owners, groups }: CompanyFormProps) {
  const { record, reload, isReloading } = useReloadedRecord(company);
  return (
    <OpenedForm
      key={record?.version}
      company={record}
      owners={owners}
      groups={groups}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
