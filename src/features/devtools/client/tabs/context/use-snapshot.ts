import { useState, useSyncExternalStore } from "react";
import type { DevtoolsSnapshot } from "../../../contracts/snapshot.types";

const SNAPSHOT_URL = "/api/gato/devtools/snapshot";

export type SnapshotStatus = "loading" | "failed" | "ready";

export type SnapshotState = {
  status: SnapshotStatus;
  snapshot: DevtoolsSnapshot | null;
};

const LOADING: SnapshotState = { status: "loading", snapshot: null };
const FAILED: SnapshotState = { status: "failed", snapshot: null };

function createSnapshotStore(url: string) {
  let state = LOADING;
  const listeners = new Set<() => void>();
  const publish = (next: SnapshotState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const load = (signal: AbortSignal) =>
    Promise.resolve()
      .then(() => fetch(url, { signal }))
      .then((response) => (response.ok ? response.json() : null))
      .then(
        (snapshot): SnapshotState =>
          snapshot === null ? FAILED : { status: "ready", snapshot },
        (): SnapshotState => FAILED,
      )
      .then((next) => {
        if (!signal.aborted) {
          publish(next);
        }
      });
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      const controller = new AbortController();
      listeners.add(listener);
      void load(controller.signal);
      return () => {
        listeners.delete(listener);
        controller.abort();
      };
    },
  };
}

export function useSnapshot(): SnapshotState {
  const [store] = useState(() => createSnapshotStore(SNAPSHOT_URL));
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
}
