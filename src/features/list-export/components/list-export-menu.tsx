"use client";

import { useState } from "react";
import { DownloadIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BusyButton } from "@/shared/components/busy-button";
import type { ExportFormat } from "@/shared/lib/list/list-export";
import { fileNameOf, saveFile } from "../download";

interface ListExportMenuProps {
  exportKey: string;
  formats: readonly ExportFormat[];
}

export function ListExportMenu({ exportKey, formats }: ListExportMenuProps) {
  const t = useTranslations("list-export");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const [isBusy, setIsBusy] = useState(false);

  function addressOf(format: ExportFormat): string {
    const params = new URLSearchParams(searchParams);
    params.delete("page");
    params.delete("pageSize");
    params.set("format", format);
    params.set("locale", locale);
    return `/api/list-exports/${exportKey}?${params}`;
  }

  async function download(format: ExportFormat) {
    setIsBusy(true);
    try {
      const response = await fetch(addressOf(format));
      const disposition = response.headers.get("content-disposition");
      if (response.ok && disposition !== null) {
        saveFile(await response.blob(), fileNameOf(disposition));
        return;
      }
      const { code, error } = await response.json();
      toast.error(code ? error : t("errors.failed"));
    } catch {
      toast.error(t("errors.failed"));
    } finally {
      setIsBusy(false);
    }
  }

  const label = (
    <>
      {!isBusy && <DownloadIcon aria-hidden="true" />}
      {t("export")}
    </>
  );
  const [onlyFormat] = formats;
  if (formats.length === 1) {
    return (
      <BusyButton
        variant="outline"
        busy={isBusy}
        onClick={() => download(onlyFormat)}
      >
        {label}
      </BusyButton>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<BusyButton variant="outline" busy={isBusy} />}
      >
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-auto min-w-40">
        {formats.map((format) => (
          <DropdownMenuItem key={format} onClick={() => download(format)}>
            {t(`format-${format}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
