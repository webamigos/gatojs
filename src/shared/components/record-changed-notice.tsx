"use client";

import { useTranslations } from "next-intl";
import { InlineAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

interface RecordChangedNoticeProps {
  code: string | undefined;
  onReload: () => void;
}

export function RecordChangedNotice({
  code,
  onReload,
}: RecordChangedNoticeProps) {
  const t = useTranslations("common");
  const tc = useTranslations("core");

  if (code !== "core.record-changed") {
    return null;
  }

  return (
    <InlineAlert
      variant="warning"
      title={tc("errors.record-changed")}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-foreground"
          onClick={() => onReload()}
        >
          {t("record-changed.reload")}
        </Button>
      }
    />
  );
}
