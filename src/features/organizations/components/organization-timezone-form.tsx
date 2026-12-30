"use client";

import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/routing";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { TimezoneOption } from "../contracts/timezone-options";
import { updateOrganizationTimezoneCommand } from "../services/commands/update-timezone-command";

interface OrganizationTimezoneFormProps {
  timezone: string | null;
  appTimezone: string;
  options: readonly TimezoneOption[];
}

export function OrganizationTimezoneForm({
  timezone,
  appTimezone,
  options,
}: OrganizationTimezoneFormProps) {
  const t = useTranslations("organizations");
  const router = useRouter();
  const { run, dialog } = useServiceModeAction();
  const fieldId = useId();
  const [selected, setSelected] = useState<string | null>(timezone);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      const result = await run(updateOrganizationTimezoneCommand, {
        timezone: selected,
      });
      if (result === null) {
        return;
      }
      if (result.success) {
        toast.success(t("toast-timezone-saved"));
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl space-y-3">
      <div className="space-y-1">
        <Label htmlFor={fieldId}>{t("timezone-label")}</Label>
        <p className="text-sm text-muted-foreground">
          {t("timezone-description")}
        </p>
      </div>
      <SearchableSelect
        id={fieldId}
        value={selected}
        onChange={setSelected}
        options={options}
        placeholder={t("timezone-app-default", { zone: appTimezone })}
      />
      <Button type="button" onClick={handleSave} disabled={saving}>
        {saving && <Loader2 className="h-4 w-4 animate-spin" />}
        {saving ? t("timezone-saving") : t("timezone-save")}
      </Button>
      {dialog}
    </div>
  );
}
