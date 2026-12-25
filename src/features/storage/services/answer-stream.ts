import type { StoredObjectStream } from "../contracts/storage.types";
import { cancelSource } from "./exact-length-write";

const WHOLE_OBJECT_BYTES = 1_048_576;
const CALLER_LIMIT_MS = 60_000;

type ByteStream = ReadableStream<Uint8Array>;
type ByteReader = ReadableStreamDefaultReader<Uint8Array>;

function whenCallerLeaves(
  signal: AbortSignal,
  stop: (reason: unknown) => void,
): void {
  if (signal.aborted) {
    stop(signal.reason);
  }
  signal.addEventListener("abort", () => stop(signal.reason));
}

async function readWhole(
  reader: ByteReader,
  signal: AbortSignal,
): Promise<ByteStream> {
  whenCallerLeaves(signal, (reason) => cancelSource(reader, reason));
  const chunks: BlobPart[] = [];
  let next = await reader.read();
  while (!next.done) {
    chunks.push(next.value as Uint8Array<ArrayBuffer>);
    next = await reader.read();
  }
  return new Blob(chunks).stream();
}

function streamWhileTaken(reader: ByteReader, signal: AbortSignal): ByteStream {
  let callerLimit: NodeJS.Timeout | undefined;

  function release(reason: unknown): void {
    clearTimeout(callerLimit);
    cancelSource(reader, reason);
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      whenCallerLeaves(signal, (reason) => {
        release(reason);
        controller.error(reason);
      });
    },
    // WHY: one chunk waits in the queue, so the next pull means that the caller
    // has taken it.
    async pull(controller) {
      clearTimeout(callerLimit);
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      controller.enqueue(value);
      callerLimit = setTimeout(() => {
        const reason = new Error("The caller took no byte for 60 seconds");
        release(reason);
        controller.error(reason);
      }, CALLER_LIMIT_MS);
    },
    cancel: release,
  });
}

export async function streamToCaller(
  { body, contentLength }: StoredObjectStream,
  signal: AbortSignal,
): Promise<ByteStream> {
  const reader = body.getReader();
  return contentLength !== undefined && contentLength <= WHOLE_OBJECT_BYTES
    ? readWhole(reader, signal)
    : streamWhileTaken(reader, signal);
}
