"use client";

import { useListUrlParams } from "@/shared/hooks/use-list-url-params";

export type { UpdateUrlParams } from "@/shared/hooks/use-list-url-params";

export function useAuditLogUrlParams(clearedHref: string) {
  return useListUrlParams("/audit-log", clearedHref);
}
