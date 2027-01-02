"use client";

import { useId, useState } from "react";
import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type CopyResult = "copied" | "copy-failed";

export function NewShareLink({ url }: { url: string }) {
  const t = useTranslations("share-links");
  const addressId = useId();
  const noteId = useId();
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
    <div className="space-y-2 rounded-md border p-4">
      <p id={noteId} className="text-sm">
        {t("copy-now")}
      </p>
      <label htmlFor={addressId} className="sr-only">
        {t("address")}
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id={addressId}
          aria-describedby={noteId}
          className="min-w-0 flex-1 basis-48 font-mono"
          readOnly
          value={url}
          onFocus={(event) => event.target.select()}
        />
        <Button type="button" variant="outline" onClick={() => void copy()}>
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
