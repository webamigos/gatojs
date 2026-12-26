"use client";

import { useRouter } from "next/navigation";
import { usePolledState } from "@/shared/lib/polling/use-polled-state";

const neverDone = () => false;

export function useOverviewPolling(): void {
  const router = useRouter();

  usePolledState({
    initial: null,
    load: async () => {
      router.refresh();
      return null;
    },
    isDone: neverDone,
  });
}
