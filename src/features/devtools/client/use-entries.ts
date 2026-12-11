"use client";

import { usePathname } from "next/navigation";
import { useContext, useMemo, useSyncExternalStore } from "react";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { entriesForView } from "../contracts/console-view";
import { ConsoleViewContext } from "./console-view-context";
import { devtoolsEntryStore } from "./entry-store-instance";

export function useEntries(kind?: string): DevtoolsEntry[] {
  const view = useContext(ConsoleViewContext);
  const { entries } = useSyncExternalStore(
    devtoolsEntryStore.subscribe,
    devtoolsEntryStore.snapshot,
    devtoolsEntryStore.snapshot,
  );
  const pathname = usePathname();
  return useMemo(
    () => entriesForView(entries, view, { kind, pathname }),
    [entries, view, kind, pathname],
  );
}

export function useStoreSnapshot() {
  return useSyncExternalStore(
    devtoolsEntryStore.subscribe,
    devtoolsEntryStore.snapshot,
    devtoolsEntryStore.snapshot,
  );
}
