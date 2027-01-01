"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/routing";
import { PercentField } from "@/shared/components/fields/percent-field";
import { formatPercent } from "@/shared/lib/numbers";
import type { TaxRateView } from "../contracts/catalog.types";
import { saveTaxRateSchema } from "../contracts/dictionary.schemas";
import { saveTaxRateCommand } from "../services/commands/save-tax-rate-command";
import { DictionaryDialog } from "./dictionary-dialog";
import { LabelledField } from "./labelled-field";
import { useCatalogAction } from "./use-catalog-action";

interface TaxRateDialogProps {
  rate?: TaxRateView;
  onClose: () => void;
}

export function TaxRateDialog({ rate, onClose }: TaxRateDialogProps) {
  const t = useTranslations("catalog");
  const locale = useLocale();
  const router = useRouter();
  const { send, isBusy, dialog } = useCatalogAction();
  const [name, setName] = useState(rate?.name ?? "");
  const [percent, setPercent] = useState("");
  const [wrong, setWrong] = useState<ReadonlySet<unknown>>(new Set());

  function save() {
    const input =
      rate === undefined ? { name, percent } : { id: rate.id, name };
    const { error } = saveTaxRateSchema.safeParse(input);
    setWrong(new Set(error?.issues.map(({ path }) => path[0])));
    if (error === undefined) {
      void send(saveTaxRateCommand, input, () => {
        toast.success(t("tax-rate-saved"));
        router.refresh();
        onClose();
      });
    }
  }

  return (
    <DictionaryDialog
      title={rate === undefined ? t("tax-rate-new") : t("tax-rate-change")}
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={save}
      serviceModeDialog={dialog}
    >
      <LabelledField
        label={t("field-name")}
        required
        hint={t("tax-rate-name-hint")}
        problem={wrong.has("name") ? t("invalid-tax-rate-name") : undefined}
      >
        {(control) => (
          <Input
            {...control}
            autoComplete="off"
            value={name}
            readOnly={isBusy}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </LabelledField>
      {rate === undefined ? (
        <LabelledField
          label={t("field-percent")}
          required
          hint={t("percent-hint")}
          problem={wrong.has("percent") ? t("invalid-percent") : undefined}
        >
          {(control) => (
            <PercentField
              {...control}
              value={percent}
              readOnly={isBusy}
              onChange={setPercent}
            />
          )}
        </LabelledField>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("percent-fixed", { percent: formatPercent(rate.percent, locale) })}
        </p>
      )}
    </DictionaryDialog>
  );
}
