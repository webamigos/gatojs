"use client";

import { useState } from "react";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import type { DayRange } from "@/shared/lib/list/day-range";

export type { UpdateUrlParams } from "@/shared/hooks/use-list-url-params";

export function useAuditLogUrlParams(clearedHref: string) {
  const { update, clear, ...params } = useListUrlParams(
    "/audit-log",
    clearedHref,
  );
  const [clearCount, setClearCount] = useState(0);

  function setDayRange({ from, to }: DayRange) {
    update((search) => {
      for (const [key, day] of Object.entries({ from, to })) {
        if (day) {
          search.set(key, day);
        } else {
          search.delete(key);
        }
      }
      search.delete("page");
    });
  }

  return {
    ...params,
    update,
    setDayRange,
    clear: () => {
      setClearCount((count) => count + 1);
      clear();
    },
    clearCount,
  };
}
