"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/i18n/routing";

interface ReloadedRecord<TRecord> {
  record: TRecord;
  reload: () => void;
  isReloading: boolean;
}

// WHY: a newer version can also come with a refresh that nobody asked for here. Taking it then
// would remove what the person has typed, so the record changes only after reload.
export function useReloadedRecord<
  TRecord extends { version: string } | undefined,
>(latest: TRecord): ReloadedRecord<TRecord> {
  const router = useRouter();
  const [record, setRecord] = useState(latest);
  const [isAsked, setIsAsked] = useState(false);
  const [isReloading, startReload] = useTransition();

  if (isAsked && !isReloading) {
    setIsAsked(false);
    if (latest?.version !== record?.version) {
      setRecord(latest);
    }
  }

  function reload(): void {
    setIsAsked(true);
    startReload(() => router.refresh());
  }

  return { record, reload, isReloading };
}
