"use client";

import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/routing";
import { FILTER_ALL } from "./audit-log-filter-fields";

export type UpdateUrlParams = (
  mutate: (params: URLSearchParams) => void,
) => void;

export function useAuditLogUrlParams(clearedHref: string) {
  const router = useRouter();
  const searchParams = useSearchParams();

  function update(mutate: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
    router.push(`/audit-log?${params.toString()}`);
  }

  function setFilter(key: string, value: string | null | undefined) {
    update((params) => {
      if (value && value !== FILTER_ALL) {
        params.set(key, value);
      } else {
        params.delete(key);
      }
      params.delete("page");
    });
  }

  return {
    searchParams,
    update,
    setFilter,
    clear: () => router.push(clearedHref),
  };
}
