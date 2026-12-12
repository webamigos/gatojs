"use client";

import { useSyncExternalStore } from "react";
import { PUPIL_NARROW_MS } from "../contracts/console-view";
import { devtoolsEntryStore } from "./entry-store-instance";

let narrow = false;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function subscribe(notify: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopListening = devtoolsEntryStore.onAppend(() => {
    if (prefersReducedMotion()) {
      return;
    }
    clearTimeout(timer);
    narrow = true;
    notify();
    timer = setTimeout(() => {
      narrow = false;
      notify();
    }, PUPIL_NARROW_MS);
  });
  return () => {
    stopListening();
    clearTimeout(timer);
    narrow = false;
  };
}

export function useNarrowPupil(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => narrow,
    () => false,
  );
}
