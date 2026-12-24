"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Updater, VisibilityState } from "@tanstack/react-table";
import { useSavedColumnVisibility } from "@/components/ui/column-visibility-provider";
import {
  columnVisibilityCookie,
  parseColumnVisibility,
} from "@/shared/lib/list/column-visibility";

const STORAGE_PREFIX = "data-table:columns:";

const NO_DEFAULT_VISIBILITY: VisibilityState = {};

interface VisibilityChange {
  storageKey: string | undefined;
  visibility: VisibilityState;
}

function subscribeToNothing() {
  return () => {};
}

function nothingStoredOnServer() {
  return null;
}

function readStored(storageKey: string | undefined): string | null {
  if (!storageKey) {
    return null;
  }
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
  } catch {
    return null;
  }
}

function writeCookie(storageKey: string, visibility: VisibilityState) {
  document.cookie = columnVisibilityCookie(storageKey, visibility);
}

function persist(storageKey: string | undefined, visibility: VisibilityState) {
  if (!storageKey) {
    return;
  }
  writeCookie(storageKey, visibility);
  try {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${storageKey}`,
      JSON.stringify(visibility),
    );
  } catch {
    // WHY: private browsing or a full quota refuses the write; the cookie and the page still
    // have the choice, so there is nothing to tell the user.
  }
}

export function useColumnVisibility(
  storageKey?: string,
  defaultVisibility: VisibilityState = NO_DEFAULT_VISIBILITY,
): [VisibilityState, (updater: Updater<VisibilityState>) => void] {
  const saved = useSavedColumnVisibility(storageKey);
  const stored = useSyncExternalStore(
    subscribeToNothing,
    () => readStored(storageKey),
    nothingStoredOnServer,
  );
  const [change, setChange] = useState<VisibilityChange | null>(null);

  const initialVisibility = useMemo(
    () => ({
      ...defaultVisibility,
      ...(parseColumnVisibility(stored) ?? saved),
    }),
    [defaultVisibility, stored, saved],
  );
  const visibility =
    change && change.storageKey === storageKey
      ? change.visibility
      : initialVisibility;

  const latestVisibility = useRef(visibility);
  useLayoutEffect(() => {
    latestVisibility.current = visibility;
  }, [visibility]);

  // WHY: choices saved before the cookie existed must reach the server, and Safari drops
  // cookies written by JavaScript after 7 days, so each visit writes the cookie again.
  useEffect(() => {
    const usable = parseColumnVisibility(readStored(storageKey));
    if (storageKey && usable) {
      writeCookie(storageKey, usable);
    }
  }, [storageKey]);

  const handleChange = useCallback(
    (updater: Updater<VisibilityState>) => {
      const next =
        typeof updater === "function"
          ? updater(latestVisibility.current)
          : updater;
      latestVisibility.current = next;
      persist(storageKey, next);
      setChange({ storageKey, visibility: next });
    },
    [storageKey],
  );

  return [visibility, handleChange];
}
