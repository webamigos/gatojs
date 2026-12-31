"use client";

import { useId, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { BusyButton } from "@/shared/components/busy-button";
import { FLAG_NOTE_MAX_LENGTH } from "../contracts/flag-change.schemas";
import type {
  AppStateChoice,
  FlagDetails,
} from "../contracts/flag-pages.types";
import { setAppValueCommand } from "../services/commands/set-app-value-command";
import { ChangeError } from "./change-error";
import { flagStateKey } from "./flag-state-key";
import { useFlagChange } from "./use-flag-change";

const STATES = ["default", "on", "off-for-everybody"] as const;

interface FlagStateFormProps {
  flag: Pick<FlagDetails, "key" | "state" | "note" | "default">;
}

export function FlagStateForm({ flag }: FlagStateFormProps) {
  const t = useTranslations("feature-flags");
  const id = useId();
  const { save, isSaving, error, dialog } = useFlagChange();
  const [state, setState] = useState<AppStateChoice>(flag.state);
  const [note, setNote] = useState(flag.note ?? "");
  const [isNoteMissing, setIsNoteMissing] = useState(false);
  const isTurningOff = state === "off-for-everybody";

  function chooseState(next: AppStateChoice) {
    setState(next);
    setIsNoteMissing(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isTurningOff && !note.trim()) {
      setIsNoteMissing(true);
      return;
    }
    const isDefault = state === "default";
    const isSaved = await save(setAppValueCommand, {
      key: flag.key,
      state,
      note: isDefault ? undefined : note,
    });
    if (isSaved && isDefault) {
      setNote("");
    }
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-4">
      <div className="space-y-3">
        <p id={`${id}-legend`} className="text-sm font-medium">
          {t("state-legend")}
        </p>
        <RadioGroup
          aria-labelledby={`${id}-legend`}
          value={state}
          onValueChange={chooseState}
        >
          {STATES.map((choice) => (
            <div key={choice} className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-${choice}`} value={choice} />
              <Label htmlFor={`${id}-${choice}`}>
                {t(flagStateKey({ state: choice, default: flag.default }))}
              </Label>
            </div>
          ))}
        </RadioGroup>
        {state === "on" && (
          <p className="text-sm text-muted-foreground">{t("on-hint")}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-note`}>{t("note")}</Label>
        <Textarea
          id={`${id}-note`}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            setIsNoteMissing(false);
          }}
          maxLength={FLAG_NOTE_MAX_LENGTH}
          disabled={state === "default"}
          aria-required={isTurningOff}
          aria-invalid={isNoteMissing}
          aria-describedby={isNoteMissing ? `${id}-note-error` : undefined}
          className="max-h-60 wrap-anywhere"
        />
        {isNoteMissing && (
          <p
            id={`${id}-note-error`}
            role="alert"
            className="text-sm text-destructive"
          >
            {t("errors.note-required")}
          </p>
        )}
      </div>
      <ChangeError error={error} />
      <BusyButton
        type="submit"
        variant={isTurningOff ? "destructive" : "default"}
        busy={isSaving}
      >
        {isTurningOff ? t("turn-off") : t("save")}
      </BusyButton>
      {dialog}
    </form>
  );
}
