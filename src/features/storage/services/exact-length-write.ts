import type { StreamWriteOptions } from "../contracts/storage.types";
import {
  StorageIncompleteWriteError,
  StorageLengthError,
} from "./storage-errors";

type ByteStream = ReadableStream<Uint8Array>;
type ByteReader = ReadableStreamDefaultReader<Uint8Array>;
type ExactWrite = (body: ByteStream, upload: AbortController) => Promise<void>;

function cancelSource(source: ByteStream | ByteReader, reason: unknown): void {
  // WHY: the caller gets the error that stopped the write; a source that also
  // fails to cancel must not replace it, or keep the caller waiting.
  source.cancel(reason).catch(() => undefined);
}

export async function cancelSourceOnFailure(
  source: ByteStream,
  write: () => Promise<void>,
): Promise<void> {
  try {
    await write();
  } catch (error) {
    cancelSource(source, error);
    throw error;
  }
}

function assertValidLength(contentLength: number): void {
  if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
    throw new StorageLengthError();
  }
}

async function* exactChunks(
  reader: ByteReader,
  contentLength: number,
  stopped: AbortSignal,
  onReceived: () => void,
): AsyncGenerator<Uint8Array, void> {
  let received = 0;
  // WHY: S3 stores the object as soon as contentLength bytes have arrived, so
  // the chunk that completes it leaves only after the source has ended.
  let heldBack: Uint8Array | undefined;
  for (;;) {
    const { done, value } = await reader.read();
    // WHY: a cancelled source looks like one that has ended.
    stopped.throwIfAborted();
    if (done) {
      break;
    }
    if (!(value instanceof Uint8Array)) {
      throw new TypeError("Stream chunks must be Uint8Array");
    }
    received += value.byteLength;
    if (received > contentLength) {
      throw new StorageLengthError();
    }
    if (value.byteLength > 0 && received === contentLength) {
      heldBack = value;
    } else {
      yield value;
    }
  }
  if (received < contentLength) {
    throw new StorageLengthError();
  }
  onReceived();
  if (heldBack !== undefined) {
    yield heldBack;
  }
}

async function readToEnd(
  chunks: AsyncGenerator<Uint8Array, void>,
): Promise<void> {
  let next = await chunks.next();
  while (!next.done) {
    next = await chunks.next();
  }
}

function guardedBody(
  chunks: AsyncGenerator<Uint8Array, void>,
  upload: AbortController,
): ByteStream {
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const { done, value } = await chunks.next();
          if (done) {
            controller.close();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          upload.abort(error);
          throw error;
        }
      },
    },
    { highWaterMark: 0 },
  );
}

async function writeGuarded(
  reader: ByteReader,
  { contentLength, signal }: StreamWriteOptions,
  write: ExactWrite,
): Promise<void> {
  // WHY: only the first abort sets the reason, so the reason of this controller
  // is the first failure of the source, the storage or the caller's signal.
  const upload = new AbortController();
  const stop = () => upload.abort(signal?.reason);
  let receivedAll = false;
  const chunks = exactChunks(reader, contentLength, upload.signal, () => {
    receivedAll = true;
  });
  upload.signal.addEventListener("abort", () =>
    cancelSource(reader, upload.signal.reason),
  );
  signal?.addEventListener("abort", stop);
  try {
    if (contentLength === 0) {
      await readToEnd(chunks);
    }
    await write(guardedBody(chunks, upload), upload);
    if (!receivedAll) {
      throw new StorageIncompleteWriteError();
    }
  } catch (error) {
    upload.abort(error);
    throw upload.signal.reason;
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

export async function writeExactLength(
  source: ByteStream,
  options: StreamWriteOptions,
  write: ExactWrite,
): Promise<void> {
  await cancelSourceOnFailure(source, async () => {
    options.signal?.throwIfAborted();
    assertValidLength(options.contentLength);
    await writeGuarded(source.getReader(), options, write);
  });
}
