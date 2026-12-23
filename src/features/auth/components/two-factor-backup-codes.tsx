"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export function TwoFactorBackupCodes({
  codes,
  refreshing,
  onSaved,
}: {
  codes: readonly string[];
  refreshing: boolean;
  onSaved: () => void;
}): ReactNode {
  const t = useTranslations("auth");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3
          ref={heading}
          tabIndex={-1}
          className="text-sm font-medium outline-none"
        >
          {t("two-factor-backup-title")}
        </h3>
        <p className="text-sm text-muted-foreground">
          {t("two-factor-backup-warning")}
        </p>
      </div>
      <ul className="grid max-w-sm grid-cols-2 gap-2 rounded-md border p-3 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button type="button" disabled={refreshing} onClick={onSaved}>
        {t("two-factor-backup-saved")}
      </Button>
    </div>
  );
}
