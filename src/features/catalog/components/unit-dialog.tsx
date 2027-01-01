"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/routing";
import type { UnitView } from "../contracts/catalog.types";
import {
  MAX_QUANTITY_DIGITS,
  saveUnitSchema,
} from "../contracts/dictionary.schemas";
import { saveUnitCommand } from "../services/commands/save-unit-command";
import { DictionaryDialog } from "./dictionary-dialog";
import { LabelledField } from "./labelled-field";
import { useCatalogAction } from "./use-catalog-action";

interface UnitDialogProps {
  unit?: UnitView;
  onClose: () => void;
}

const DIGITS = Array.from({ length: MAX_QUANTITY_DIGITS + 1 }, (_, n) => n);

export function UnitDialog({ unit, onClose }: UnitDialogProps) {
  const t = useTranslations("catalog");
  const router = useRouter();
  const { send, isBusy, dialog } = useCatalogAction();
  const [name, setName] = useState(unit?.name ?? "");
  const [quantityDigits, setQuantityDigits] = useState(
    unit?.quantityDigits ?? 0,
  );
  const [isRefused, setIsRefused] = useState(false);

  function save() {
    const input = { id: unit?.id, name, quantityDigits };
    const isWrong = !saveUnitSchema.safeParse(input).success;
    setIsRefused(isWrong);
    if (!isWrong) {
      void send(saveUnitCommand, input, () => {
        toast.success(t("unit-saved"));
        router.refresh();
        onClose();
      });
    }
  }

  return (
    <DictionaryDialog
      title={unit === undefined ? t("unit-new") : t("unit-change")}
      isBusy={isBusy}
      onClose={onClose}
      onSubmit={save}
      serviceModeDialog={dialog}
    >
      <LabelledField
        label={t("field-name")}
        required
        hint={t("unit-name-hint")}
        problem={isRefused ? t("invalid-unit-name") : undefined}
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
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("field-digits")}</legend>
        <RadioGroup
          value={String(quantityDigits)}
          onValueChange={(value) => setQuantityDigits(Number(value))}
          readOnly={isBusy}
        >
          {DIGITS.map((digits) => (
            <Label key={digits} className="flex items-center gap-2 font-normal">
              <RadioGroupItem value={String(digits)} />
              {t(`digits-${digits as 0 | 1 | 2 | 3}`)}
            </Label>
          ))}
        </RadioGroup>
      </fieldset>
    </DictionaryDialog>
  );
}
