import { SafeFetchError } from "@/shared/lib/outbound/safe-fetch-error";

export interface StreamWatch {
  signal: AbortSignal;
  startSilence(): void;
  endSilence(): void;
  end(): void;
}

export function watchStream(
  callerSignal: AbortSignal | undefined,
  limits: { totalMs: number; idleMs: number },
): StreamWatch {
  const limit = new AbortController();
  const expire = () => limit.abort(new SafeFetchError("timeout"));
  const totalTimer = setTimeout(expire, limits.totalMs);
  let idleTimer: NodeJS.Timeout | undefined;
  const endSilence = () => clearTimeout(idleTimer);

  return {
    signal: AbortSignal.any([
      limit.signal,
      ...(callerSignal === undefined ? [] : [callerSignal]),
    ]),
    startSilence() {
      idleTimer = setTimeout(expire, limits.idleMs);
    },
    endSilence,
    end() {
      clearTimeout(totalTimer);
      endSilence();
    },
  };
}

// WHY: the time between two reads belongs to onEvent, so only waiting for the service counts as silence.
export async function* watchedChunks(
  chunks: AsyncIterable<Buffer>,
  watch: StreamWatch,
): AsyncGenerator<Buffer> {
  watch.startSilence();
  for await (const chunk of chunks) {
    watch.endSilence();
    yield chunk;
    watch.startSilence();
  }
  watch.endSilence();
}
