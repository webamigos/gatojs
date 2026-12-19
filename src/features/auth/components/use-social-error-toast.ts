"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

export interface SocialErrorProp {
  key: string;
  values?: Record<string, string>;
}

export function useSocialErrorToast(error: SocialErrorProp | undefined): void {
  const t = useTranslations();
  const shown = useRef(false);

  useEffect(() => {
    if (error === undefined || shown.current) {
      return;
    }
    shown.current = true;
    toast.error(t(error.key, error.values));
  }, [error, t]);
}
