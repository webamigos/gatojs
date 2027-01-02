"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { FormHint } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { locales } from "@/i18n/locales.generated";
import { BusyButton } from "@/shared/components/busy-button";
import { DecimalField } from "@/shared/components/fields/decimal-field";
import { PercentField } from "@/shared/components/fields/percent-field";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { QuoteSettingsView } from "../contracts/quote.types";
import { updateSettingsSchema } from "../contracts/settings.schemas";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useQuotesAction } from "./use-quotes-action";

type ConsentTexts = Partial<Record<(typeof locales)[number], string>>;

interface OpenedSettingsProps {
  settings: QuoteSettingsView;
  onReload: () => void;
  isReloading: boolean;
}

function wholeNumber(text: string): number {
  return text === "" ? Number.NaN : Number(text);
}

function OpenedSettings({
  settings,
  onReload,
  isReloading,
}: OpenedSettingsProps) {
  const t = useTranslations("quotes");
  const tc = useTranslations("common");
  const languages = new Intl.DisplayNames([useLocale()], { type: "language" });
  const { send, code, isBusy: isSaving, dialog } = useQuotesAction();
  const isBusy = isSaving || isReloading;
  const [approvalsOn, setApprovalsOn] = useState(settings.approvalsOn);
  const [maxDiscountPercent, setMaxDiscount] = useState(
    settings.maxDiscountPercent,
  );
  const [validForDays, setValidFor] = useState(String(settings.validForDays));
  const [linkDaysAfterEnd, setLinkDays] = useState(
    String(settings.linkDaysAfterEnd),
  );
  const [consent, setConsent] = useState<ConsentTexts>(() =>
    Object.fromEntries(
      locales.map((locale) => [locale, settings.consentText[locale] ?? ""]),
    ),
  );
  const [wrong, setWrong] = useState<ReadonlySet<string>>(new Set());

  function save() {
    const input = {
      version: settings.version,
      approvalsOn,
      maxDiscountPercent,
      validForDays: wholeNumber(validForDays),
      linkDaysAfterEnd: wholeNumber(linkDaysAfterEnd),
      consentText: consent,
    };
    const { error } = updateSettingsSchema.safeParse(input);
    setWrong(new Set(error?.issues.map(({ path }) => path.join("."))));
    if (error === undefined) {
      void send(updateSettingsCommand, input, () => {
        toast.success(t("settings-saved"));
        onReload();
      });
    }
  }

  return (
    <form
      method="post"
      noValidate
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <SectionCard title={t("section-approvals")}>
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <Switch
                id="approvals-on"
                aria-describedby="approvals-note"
                checked={approvalsOn}
                onCheckedChange={setApprovalsOn}
                disabled={isBusy}
              />
              <Label htmlFor="approvals-on">{t("field-approvals")}</Label>
            </div>
            <FormHint id="approvals-note">
              {approvalsOn ? t("approvals-on-hint") : t("approvals-off-hint")}
            </FormHint>
          </div>
          <LabelledField
            label={t("field-max-discount")}
            required
            hint={t("max-discount-hint")}
            problem={
              wrong.has("maxDiscountPercent")
                ? t("invalid-discount")
                : undefined
            }
            className="max-w-xs"
          >
            {(attributes) => (
              <PercentField
                {...attributes}
                value={maxDiscountPercent}
                onChange={setMaxDiscount}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
        </div>
      </SectionCard>
      <SectionCard title={t("section-days")}>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <LabelledField
            label={t("field-valid-for-days")}
            required
            hint={t("valid-for-days-hint")}
            problem={
              wrong.has("validForDays")
                ? t("invalid-valid-for-days")
                : undefined
            }
          >
            {(attributes) => (
              <DecimalField
                {...attributes}
                value={validForDays}
                onChange={setValidFor}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("field-link-days")}
            required
            hint={t("link-days-hint")}
            problem={
              wrong.has("linkDaysAfterEnd") ? t("invalid-link-days") : undefined
            }
          >
            {(attributes) => (
              <DecimalField
                {...attributes}
                value={linkDaysAfterEnd}
                onChange={setLinkDays}
                readOnly={isBusy}
              />
            )}
          </LabelledField>
        </div>
      </SectionCard>
      <SectionCard title={t("section-consent")}>
        <div className="space-y-4">
          {locales.map((locale) => (
            <LabelledField
              key={locale}
              label={t("field-consent", {
                language: languages.of(locale) ?? locale,
              })}
              hint={t("consent-hint")}
              problem={
                wrong.has(`consentText.${locale}`)
                  ? t("invalid-consent")
                  : undefined
              }
            >
              {(attributes) => (
                <Textarea
                  {...attributes}
                  rows={3}
                  value={consent[locale]}
                  onChange={({ target }) =>
                    setConsent({ ...consent, [locale]: target.value })
                  }
                  readOnly={isBusy}
                />
              )}
            </LabelledField>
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

export function SettingsForm({ settings }: { settings: QuoteSettingsView }) {
  const latest = useMemo(
    () => ({ version: settings.version ?? "", settings }),
    [settings],
  );
  const { record, reload, isReloading } = useReloadedRecord(latest);
  return (
    <OpenedSettings
      key={record.version}
      settings={record.settings}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
