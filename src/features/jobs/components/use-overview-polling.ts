"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export const OVERVIEW_POLL_VISIBLE_MS = 5000;
export const OVERVIEW_POLL_HIDDEN_MS = 30000;

function nextDelayMs(): number {
  return document.visibilityState === "hidden"
    ? OVERVIEW_POLL_HIDDEN_MS
    : OVERVIEW_POLL_VISIBLE_MS;
}

export function useOverviewPolling(): void {
  const router = useRouter();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        router.refresh();
        schedule();
      }, nextDelayMs());
    };
    schedule();
    return () => clearTimeout(timer);
  }, [router]);
}
