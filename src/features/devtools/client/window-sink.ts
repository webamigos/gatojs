import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { redact } from "@/shared/lib/redaction/redact";
import type { EntryStore } from "../contracts/entry-store";
import { CHANNEL_VERSION, POPOUT_CHANNEL } from "../contracts/popout";

let browserSeq = 0;

const ignoreProbeFailure = (): void => undefined;

type SinkChannel = Pick<BroadcastChannel, "postMessage" | "close">;

const silentChannel: SinkChannel = {
  postMessage: ignoreProbeFailure,
  close: ignoreProbeFailure,
};

export function installWindowSink(store: EntryStore): () => void {
  const channel: SinkChannel =
    typeof BroadcastChannel === "undefined"
      ? silentChannel
      : new BroadcastChannel(POPOUT_CHANNEL);
  installDevtoolsSink(
    {
      record(kind, data) {
        browserSeq -= 1;
        const entry = {
          seq: browserSeq,
          at: new Date().toISOString(),
          session: null,
          requestId: null,
          page: window.location.pathname,
          kind,
          module: null,
          durationMs: null,
          data: redact(data),
        };
        // WHY: probes fire while other components render (can() in a nav useMemo);
        // a synchronous notification would set console state mid-render.
        store.append([entry], { notify: "microtask" });
        const epoch = store.snapshot().epoch;
        if (epoch !== null) {
          channel.postMessage({ v: CHANNEL_VERSION, epoch, entry });
        }
      },
    },
    ignoreProbeFailure,
  );
  return () => {
    removeDevtoolsSink();
    channel.close();
  };
}
