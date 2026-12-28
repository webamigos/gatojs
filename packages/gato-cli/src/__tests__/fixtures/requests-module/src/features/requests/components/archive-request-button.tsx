"use client";

import { useTranslations } from "next-intl";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { archiveRequestCommand } from "../services/commands/archive-request-command";

interface ArchiveRequestButtonProps {
  requestId: string;
  number: string;
  openItems: number;
}

export function ArchiveRequestButton({
  requestId,
  number,
  openItems,
}: ArchiveRequestButtonProps) {
  const t = useTranslations("requests");
  return (
    <ArchiveButton
      action={archiveRequestCommand}
      recordId={requestId}
      recordLabel={number}
      description={
        openItems > 0 ? t("archive-items", { count: openItems }) : undefined
      }
      reason="optional"
    />
  );
}
