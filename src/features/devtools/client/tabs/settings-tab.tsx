import type { KeyboardEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { DEFAULT_SHORTCUT, shortcutFromEvent } from "../../contracts/shortcut";

export type SettingsTabProps = {
  shortcut: string;
  thisPageOnly: boolean;
  buttonHidden: boolean;
  onShortcutChange: (shortcut: string) => void;
  onThisPageOnlyChange: (value: boolean) => void;
  onButtonHiddenChange: (value: boolean) => void;
};

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function SettingsTab({
  shortcut,
  thisPageOnly,
  buttonHidden,
  onShortcutChange,
  onThisPageOnlyChange,
  onButtonHiddenChange,
}: SettingsTabProps) {
  const t = useTranslations("settings");

  const recordShortcut = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" || event.key === "Tab") {
      return;
    }
    event.preventDefault();
    const next = shortcutFromEvent(event.nativeEvent);
    if (next !== null) {
      onShortcutChange(next);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl">
      <SettingRow
        title={t("shortcut.label")}
        description={t("shortcut.description")}
      >
        <Input
          readOnly
          value={shortcut}
          placeholder={t("shortcut.placeholder")}
          aria-label={t("shortcut.label")}
          onKeyDown={recordShortcut}
          className="w-40 cursor-pointer text-center font-mono text-xs md:text-xs"
        />
        <Button
          variant="outline"
          size="sm"
          disabled={shortcut === DEFAULT_SHORTCUT}
          onClick={() => onShortcutChange(DEFAULT_SHORTCUT)}
        >
          {t("shortcut.reset")}
        </Button>
      </SettingRow>
      <SettingRow
        title={t("hideButton.label")}
        description={t("hideButton.description")}
      >
        <Switch
          checked={buttonHidden}
          onCheckedChange={onButtonHiddenChange}
          aria-label={t("hideButton.label")}
        />
      </SettingRow>
      <SettingRow
        title={t("thisPageOnly.label")}
        description={t("thisPageOnly.description")}
      >
        <Switch
          checked={thisPageOnly}
          onCheckedChange={onThisPageOnlyChange}
          aria-label={t("thisPageOnly.label")}
        />
      </SettingRow>
    </div>
  );
}
