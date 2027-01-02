"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { BusyButton } from "@/shared/components/busy-button";
import { DecimalField } from "@/shared/components/fields/decimal-field";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { InquirySettingsView } from "../contracts/inquiry.types";
import { updateSettingsSchema } from "../contracts/settings.schemas";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useInquiriesAction } from "./use-inquiries-action";

interface SettingsCardProps {
  settings: InquirySettingsView;
}

interface OpenedSettingsProps extends SettingsCardProps {
  onReload: () => void;
  isReloading: boolean;
}

function OpenedSettings({
  settings,
  onReload,
  isReloading,
}: OpenedSettingsProps) {
  const t = useTranslations("inquiries");
  const tc = useTranslations("common");
  const { send, code, isBusy: isSaving, dialog } = useInquiriesAction();
  const isBusy = isSaving || isReloading;
  const [keepMonths, setKeepMonths] = useState(String(settings.keepMonths));
  const [isWrong, setIsWrong] = useState(false);

  function save() {
    const input = {
      version: settings.version,
      keepMonths: keepMonths === "" ? Number.NaN : Number(keepMonths),
    };
    const { success } = updateSettingsSchema.safeParse(input);
    setIsWrong(!success);
    if (success) {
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
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <LabelledField
        label={t("field-keep-months")}
        required
        hint={t("keep-months-hint")}
        problem={isWrong ? t("invalid-keep-months") : undefined}
      >
        {(control) => (
          <DecimalField
            {...control}
            value={keepMonths}
            onChange={setKeepMonths}
            readOnly={isBusy}
            className="max-w-32"
          />
        )}
      </LabelledField>
      <RecordChangedNotice code={code} onReload={onReload} />
      <BusyButton type="submit" busy={isBusy}>
        {tc("save")}
      </BusyButton>
      {dialog}
    </form>
  );
}

export function SettingsCard({ settings }: SettingsCardProps) {
  const t = useTranslations("inquiries");
  const latest = useMemo(
    () => ({ version: settings.version ?? "", settings }),
    [settings],
  );
  const { record, reload, isReloading } = useReloadedRecord(latest);
  return (
    <SectionCard title={t("section-keeping")}>
      <OpenedSettings
        key={record.version}
        settings={record.settings}
        onReload={reload}
        isReloading={isReloading}
      />
    </SectionCard>
  );
}
