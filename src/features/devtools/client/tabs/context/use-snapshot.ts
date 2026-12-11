import { useState, useSyncExternalStore } from "react";
import type { DevtoolsSnapshot } from "../../../contracts/snapshot.types";

const SNAPSHOT_URL = "/api/gato/devtools/snapshot";

type SnapshotState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; snapshot: DevtoolsSnapshot };

function createSnapshotStore(url: string) {
  let state: SnapshotState = { status: "loading" };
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
          snapshot === null
            ? { status: "failed" }
            : { status: "ready", snapshot },
        (): SnapshotState => ({ status: "failed" }),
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

export function useSnapshot(): DevtoolsSnapshot | null {
  const [store] = useState(() => createSnapshotStore(SNAPSHOT_URL));
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  return state.status === "ready" ? state.snapshot : null;
}
