import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { redact } from "@/shared/lib/redaction/redact";
import type { EntryStore } from "../contracts/entry-store";

let browserSeq = 0;

const ignoreProbeFailure = (): void => undefined;

export function installWindowSink(store: EntryStore): () => void {
  installDevtoolsSink(
    {
      record(kind, data) {
        browserSeq -= 1;
        store.append([
          {
            seq: browserSeq,
            at: new Date().toISOString(),
            session: null,
            requestId: null,
            page: window.location.pathname,
            kind,
            module: null,
            durationMs: null,
            data: redact(data),
          },
        ]);
      },
    },
    ignoreProbeFailure,
  );
  return removeDevtoolsSink;
}
