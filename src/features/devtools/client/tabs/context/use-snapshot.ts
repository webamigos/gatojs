import { useEffect, useState } from "react";
import type { DevtoolsSnapshot } from "../../../contracts/snapshot.types";

const SNAPSHOT_URL = "/api/gato/devtools/snapshot";

export function useSnapshot(): DevtoolsSnapshot | null {
  const [snapshot, setSnapshot] = useState<DevtoolsSnapshot | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const settle = (next: DevtoolsSnapshot | null) => {
      if (!controller.signal.aborted) {
        setSnapshot(next);
      }
    };
    Promise.resolve()
      .then(() => fetch(SNAPSHOT_URL, { signal: controller.signal }))
      .then((response) => (response.ok ? response.json() : null))
      .then(settle, () => settle(null));
    return () => controller.abort();
  }, []);

  return snapshot;
}
