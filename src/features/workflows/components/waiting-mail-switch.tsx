"use client";

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { setWaitingMailCommand } from "../services/commands/set-waiting-mail-command";

export function WaitingMailSwitch({ enabled }: { enabled: boolean }) {
  const t = useTranslations("workflows");
  const te = useTranslations("errors");
  const id = useId();
  const { run, dialog } = useServiceModeAction();
  const [checked, setChecked] = useState(enabled);
  const saving = useRef(false);

  async function save(next: boolean): Promise<boolean> {
    try {
      const result = await run(setWaitingMailCommand, { enabled: next });
      if (result?.success === false) {
        toast.error(result.error ?? te("generic"));
      }
      return result?.success === true;
    } catch {
      toast.error(te("connection"));
      return false;
    }
  }

  async function change(next: boolean): Promise<void> {
    if (saving.current) {
      return;
    }
    saving.current = true;
    setChecked(next);
    if (!(await save(next))) {
      setChecked(!next);
    }
    saving.current = false;
  }

  return (
    <div className="flex items-center gap-2">
      <Switch
        id={id}
        aria-labelledby={`${id}-label`}
        checked={checked}
        onCheckedChange={change}
      />
      <Label id={`${id}-label`} htmlFor={id} className="leading-snug">
        {t("waiting-mail")}
      </Label>
      {dialog}
    </div>
  );
}
