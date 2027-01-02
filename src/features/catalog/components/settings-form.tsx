"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { BusyButton } from "@/shared/components/busy-button";
import { PercentField } from "@/shared/components/fields/percent-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { CatalogSettingsView } from "../contracts/catalog.types";
import { updateSettingsSchema } from "../contracts/settings.schemas";
import { currencyOptions } from "../currency-options";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useCatalogAction } from "./use-catalog-action";

interface SettingsFormProps {
  settings: CatalogSettingsView;
  units: readonly SelectOption[];
  rates: readonly SelectOption[];
}

interface OpenedSettingsProps extends SettingsFormProps {
  onReload: () => void;
  isReloading: boolean;
}

function OpenedSettings({
  settings,
  units,
  rates,
  onReload,
  isReloading,
}: OpenedSettingsProps) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const currencies = currencyOptions(useLocale());
  const { send, code, isBusy: isSaving, dialog } = useCatalogAction();
  const isBusy = isSaving || isReloading;
  const { version, defaultMinMarginPercent: savedMargin } = settings;
  const [currency, setCurrency] = useState(settings.currency);
  const [defaultTaxRateId, setTaxRate] = useState(settings.defaultTaxRateId);
  const [defaultUnitId, setUnit] = useState(settings.defaultUnitId);
  const [margin, setMargin] = useState(savedMargin ?? "");
  const [wrong, setWrong] = useState<ReadonlySet<unknown>>(new Set());

  function save() {
    const input = {
      version,
      currency: currency ?? "",
      defaultTaxRateId,
      defaultUnitId,
      ...(savedMargin !== undefined && { defaultMinMarginPercent: margin }),
    };
    const { error } = updateSettingsSchema.safeParse(input);
    setWrong(new Set(error?.issues.map(({ path }) => path[0])));
    if (error === undefined) {
      void send(updateSettingsCommand, input, () => {
        toast.success(t("settings-saved"));
        onReload();
      });
    }
  }

  return (
    <SectionCard title={t("section-settings")}>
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
            label={t("field-currency")}
            required
            hint={t("currency-hint")}
            problem={wrong.has("currency") ? t("invalid-currency") : undefined}
          >
            {(control) => (
              <SearchableSelect
                {...control}
                value={currency}
                onChange={setCurrency}
                options={currencies}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
          {savedMargin !== undefined && (
            <LabelledField
              label={t("field-margin")}
              hint={t("margin-hint")}
              problem={
                wrong.has("defaultMinMarginPercent")
                  ? t("invalid-margin")
                  : undefined
              }
            >
              {(control) => (
                <PercentField
                  {...control}
                  value={margin}
                  onChange={setMargin}
                  readOnly={isBusy}
                />
              )}
            </LabelledField>
          )}
          <LabelledField label={t("field-default-unit")}>
            {(control) => (
              <SearchableSelect
                {...control}
                value={defaultUnitId}
                onChange={setUnit}
                options={units}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
          <LabelledField label={t("field-default-tax-rate")}>
            {(control) => (
              <SearchableSelect
                {...control}
                value={defaultTaxRateId}
                onChange={setTaxRate}
                options={rates}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
        </div>
        <RecordChangedNotice code={code} onReload={onReload} />
        <BusyButton type="submit" busy={isBusy}>
          {tc("save")}
        </BusyButton>
      </form>
      {dialog}
    </SectionCard>
  );
}

export function SettingsForm({ settings, ...lists }: SettingsFormProps) {
  const latest = useMemo(
    () => ({ version: settings.version ?? "", settings }),
    [settings],
  );
  const { record, reload, isReloading } = useReloadedRecord(latest);
  return (
    <OpenedSettings
      key={record.version}
      settings={record.settings}
      {...lists}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
