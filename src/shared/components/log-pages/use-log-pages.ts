"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { mergeLogPages, type LogPage } from "./merge-log-pages";

export type LoadOlder<Row extends { id: string }> = (
  cursor: string,
) => Promise<LogPage<Row>>;

export function useLogPages<Row extends { id: string }>(
  newest: LogPage<Row>,
  loadOlder: LoadOlder<Row>,
) {
  const te = useTranslations("errors");
  const [loaded, setLoaded] = useState<LogPage<Row> | null>(null);
  const [loading, setLoading] = useState(false);
  const { items, nextCursor } = mergeLogPages(newest, loaded);

  async function loadNext(
    cursor: string,
    onLastPage: (firstAddedId: string | undefined) => void,
  ) {
    setLoading(true);
    try {
      const older = await loadOlder(cursor);
      if (older.nextCursor === null) {
        onLastPage((older.items[0] ?? items.at(-1))?.id);
      }
      setLoaded({
        items: [...items, ...older.items],
        nextCursor: older.nextCursor,
      });
    } catch {
      toast.error(te("connection"));
    } finally {
      setLoading(false);
    }
  }

  return { items, nextCursor, loading, loadNext };
}
