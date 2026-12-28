"use client";

import { startTransition, useOptimistic } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { ListUrlParams } from "@/shared/hooks/use-list-url-params";

interface ArchivedFilterProps extends Pick<ListUrlParams, "setFilter"> {
  archived: boolean;
}

export function ArchivedFilter({ archived, setFilter }: ArchivedFilterProps) {
  const t = useTranslations("archive");
  const [showsArchived, setShowsArchived] = useOptimistic(archived);
  const views = [
    { isArchive: false, label: t("filter-active") },
    { isArchive: true, label: t("filter-archived") },
  ];

  function show(isArchive: boolean) {
    startTransition(() => {
      setShowsArchived(isArchive);
      setFilter("archived", isArchive ? "true" : null);
    });
  }

  return (
    <div className="flex items-center gap-2">
      {views.map(({ isArchive, label }) => (
        <Button
          key={label}
          type="button"
          size="toolbar"
          variant={showsArchived === isArchive ? "secondary" : "outline"}
          aria-pressed={showsArchived === isArchive}
          onClick={() => show(isArchive)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
