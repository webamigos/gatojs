"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { buttonVariants } from "@/components/ui/button-variants";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { DayField } from "@/shared/components/fields/day-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { savePriceListSchema } from "../contracts/price.schemas";
import type { PriceListDetails } from "../contracts/price.types";
import { currencyOptions } from "../currency-options";
import { savePriceListCommand } from "../services/commands/save-price-list-command";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useCatalogAction } from "./use-catalog-action";

interface PriceListFormProps {
  list?: PriceListDetails;
  defaultCurrency?: string | null;
  groups: readonly SelectOption[];
}

interface OpenedFormProps extends PriceListFormProps {
  onReload: () => void;
  isReloading: boolean;
}

function initialValues(
  list: PriceListDetails | undefined,
  defaultCurrency: string | null,
) {
  return {
    name: list?.name ?? "",
    currency: list?.currency ?? defaultCurrency,
    forEveryone: list?.forEveryone ?? false,
    groupIds: list?.groups.map(({ id }) => id) ?? [],
    validFrom: list?.validFrom ?? "",
    validTo: list?.validTo ?? "",
  };
}

function OpenedForm({
  list,
  defaultCurrency = null,
  groups,
  onReload,
  isReloading,
}: OpenedFormProps) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const router = useRouter();
  const currencies = currencyOptions(useLocale());
  const { send, code, isBusy: isSaving, dialog } = useCatalogAction();
  const isBusy = isSaving || isReloading;
  const [values, setValues] = useState(() =>
    initialValues(list, defaultCurrency),
  );
  const [wrong, setWrong] = useState<ReadonlySet<unknown>>(new Set());
  const problem = (field: string, text: string) =>
    wrong.has(field) ? text : undefined;
  const change = (next: Partial<typeof values>) =>
    setValues((current) => ({ ...current, ...next }));

  function save() {
    const input = {
      ...(list && { id: list.id, version: list.version }),
      ...values,
      currency: values.currency ?? "",
      validFrom: values.validFrom || null,
      validTo: values.validTo || null,
    };
    const { error } = savePriceListSchema.safeParse(input);
    const fields = new Set<unknown>(error?.issues.map(({ path }) => path[0]));
    if (
      fields.size === 0 &&
      input.validFrom !== null &&
      input.validTo !== null &&
      input.validTo < input.validFrom
    ) {
      fields.add("period");
    }
    setWrong(fields);
    if (fields.size === 0) {
      void send(savePriceListCommand, input, (saved) => {
        toast.success(t("price-list-saved"));
        router.push(`/catalog/price-lists/${saved?.id}`);
      });
    }
  }

  function toggleGroup(groupId: string, isChosen: boolean) {
    change({
      groupIds: isChosen
        ? [...values.groupIds, groupId]
        : values.groupIds.filter((id) => id !== groupId),
    });
  }

  return (
    <SectionCard title={t("section-price-list")}>
      <form
        method="post"
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <LabelledField
            label={t("field-name")}
            required
            problem={problem("name", t("invalid-price-list-name"))}
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                value={values.name}
                readOnly={isBusy}
                onChange={(event) => change({ name: event.target.value })}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("col-currency")}
            required
            hint={list?.hasPrices ? t("currency-locked-hint") : undefined}
            problem={problem("currency", t("invalid-currency"))}
          >
            {(control) => (
              <SearchableSelect
                {...control}
                value={values.currency}
                onChange={(currency) => change({ currency })}
                options={currencies}
                readOnly={isBusy || list?.hasPrices}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("field-valid-from")}
            hint={t("valid-from-hint")}
            problem={problem("validFrom", t("invalid-day"))}
          >
            {(control) => (
              <DayField
                {...control}
                value={values.validFrom}
                onChange={(validFrom) => change({ validFrom })}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("field-valid-to")}
            hint={t("valid-to-hint")}
            problem={
              problem("validTo", t("invalid-day")) ??
              problem("period", t("invalid-period"))
            }
          >
            {(control) => (
              <DayField
                {...control}
                value={values.validTo}
                onChange={(validTo) => change({ validTo })}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">{t("col-audience")}</legend>
          <Label className="flex items-center gap-2 font-normal">
            <Checkbox
              checked={values.forEveryone}
              readOnly={isBusy}
              onCheckedChange={(forEveryone) => change({ forEveryone })}
            />
            {t("for-everyone")}
          </Label>
          {groups.map(({ value, label }) => (
            <Label key={value} className="flex items-center gap-2 font-normal">
              <Checkbox
                checked={values.groupIds.includes(value)}
                readOnly={isBusy}
                onCheckedChange={(isChosen) => toggleGroup(value, isChosen)}
              />
              <span className="wrap-anywhere">{label}</span>
            </Label>
          ))}
          {groups.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("groups-none")}</p>
          )}
        </fieldset>
        <RecordChangedNotice code={code} onReload={onReload} />
        <div className="flex flex-wrap items-center gap-2">
          <BusyButton type="submit" busy={isBusy}>
            {tc("save")}
          </BusyButton>
          <Link
            href={`/catalog/price-lists${list ? `/${list.id}` : ""}`}
            className={buttonVariants({ variant: "outline" })}
          >
            {tc("cancel")}
          </Link>
        </div>
      </form>
      {dialog}
    </SectionCard>
  );
}

export function PriceListForm({ list, ...props }: PriceListFormProps) {
  const { record, reload, isReloading } = useReloadedRecord(list);
  return (
    <OpenedForm
      key={record?.version}
      list={record}
      {...props}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
