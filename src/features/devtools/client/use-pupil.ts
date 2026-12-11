"use client";

import { useEffect, useState } from "react";
import { PUPIL_NARROW_MS } from "../contracts/console-view";
import { devtoolsEntryStore } from "./entry-store-instance";

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function useNarrowPupil(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stopListening = devtoolsEntryStore.onAppend(() => {
      if (prefersReducedMotion()) {
        return;
      }
      if (timer !== null) {
        clearTimeout(timer);
      }
      setNarrow(true);
      timer = setTimeout(() => setNarrow(false), PUPIL_NARROW_MS);
    });
    return () => {
      stopListening();
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, []);
  return narrow;
}
