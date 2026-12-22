"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { clientModules } from "@/modules.client.generated";
import { findAuditActionLabel } from "./audit-action-labels";

export function useAuditActionLabel(): (action: string) => string {
  const root = useTranslations();
  return useCallback(
    (action: string) => {
      const found = findAuditActionLabel(action, clientModules);
      return found ? root(`${found.namespace}.${found.labelKey}`) : action;
    },
    [root],
  );
}
