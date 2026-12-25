import { useSyncExternalStore } from "react";

function subscribeToNothing(): () => void {
  return () => undefined;
}

// WHY: the snapshot function stays inline: a new one per render makes React read the address again
// after the commit, and the router changes the address only then.
export function usePageQuery(): string {
  return useSyncExternalStore(
    subscribeToNothing,
    () => window.location.search,
    () => "",
  );
}
