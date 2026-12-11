"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { devtoolsEntryStore } from "./entry-store-instance";

export function useEntries(kind?: string): DevtoolsEntry[] {
  const { entries } = useSyncExternalStore(
    devtoolsEntryStore.subscribe,
    devtoolsEntryStore.snapshot,
    devtoolsEntryStore.snapshot,
  );
  return useMemo(
    () =>
      kind === undefined
        ? entries
        : entries.filter((entry) => entry.kind === kind),
    [entries, kind],
  );
}
