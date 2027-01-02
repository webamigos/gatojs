"use client";

import { useId, useState } from "react";
import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type CopyResult = "copied" | "copy-failed";

export function FormAddress({ title, url }: { title: string; url: string }) {
  const t = useTranslations("inquiries");
  const id = useId();
  const [result, setResult] = useState<CopyResult | null>(null);

  async function copy() {
    setResult(null);
    try {
      await navigator.clipboard.writeText(url);
      setResult("copied");
    } catch {
      setResult("copy-failed");
    }
  }

  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {t("address-of", { title })}
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id={id}
          className="min-w-0 flex-1 basis-48 font-mono"
          readOnly
          value={url}
          onFocus={(event) => event.target.select()}
        />
        <Button
          type="button"
          variant="outline"
          aria-label={t("action-of", { action: t("copy"), title })}
          onClick={() => void copy()}
        >
          <Copy aria-hidden="true" />
          {t("copy")}
        </Button>
      </div>
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {result !== null && t(result)}
      </p>
    </div>
  );
}
