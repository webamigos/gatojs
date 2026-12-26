"use client";

import { useId, useState } from "react";
import { ChevronsUpDown, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useRouter } from "@/i18n/routing";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { cn } from "@/shared/lib/utils";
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
  const triggerId = useId();
  const [selected, setSelected] = useState<string | null>(timezone);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const appDefaultLabel = t("timezone-app-default", { zone: appTimezone });
  const selectedLabel =
    options.find((option) => option.value === selected)?.label ??
    selected ??
    appDefaultLabel;

  function choose(value: string | null) {
    setSelected(value);
    setOpen(false);
  }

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
        <Label htmlFor={triggerId}>{t("timezone-label")}</Label>
        <p className="text-sm text-muted-foreground">
          {t("timezone-description")}
        </p>
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          id={triggerId}
          role="combobox"
          aria-expanded={open}
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-xs",
            "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
          )}
        >
          <span className="truncate">{selectedLabel}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--anchor-width) p-0">
          <Command>
            <CommandInput placeholder={t("timezone-search")} />
            <CommandList>
              <CommandEmpty>{t("timezone-empty")}</CommandEmpty>
              <CommandGroup>
                <CommandItem
                  value={appDefaultLabel}
                  data-checked={selected === null}
                  onSelect={() => choose(null)}
                >
                  {appDefaultLabel}
                </CommandItem>
                {options.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={option.label}
                    data-checked={selected === option.value}
                    onSelect={() => choose(option.value)}
                  >
                    {option.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <Button type="button" onClick={handleSave} disabled={saving}>
        {saving && <Loader2 className="h-4 w-4 animate-spin" />}
        {saving ? t("timezone-saving") : t("timezone-save")}
      </Button>
      {dialog}
    </div>
  );
}
