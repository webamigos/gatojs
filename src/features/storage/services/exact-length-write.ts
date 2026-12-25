import { StorageLengthError } from "./storage-errors";

type ByteStream = ReadableStream<Uint8Array>;
type ByteReader = ReadableStreamDefaultReader<Uint8Array>;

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
): AsyncGenerator<Uint8Array, void> {
  let received = 0;
  // WHY: S3 stores the object as soon as contentLength bytes have arrived, so
  // the chunk that completes it leaves only after the source has ended.
  let heldBack: Uint8Array | undefined;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    received += value.byteLength;
    if (received > contentLength) {
      throw new StorageLengthError();
    }
    if (value.byteLength > 0 && received === contentLength) {
      heldBack = value;
    } else if (value.byteLength > 0) {
      yield value;
    }
  }
  if (received < contentLength) {
    throw new StorageLengthError();
  }
  if (heldBack !== undefined) {
    yield heldBack;
  }
}

function guardedBody(
  chunks: AsyncGenerator<Uint8Array, void>,
  onFailure: (error: unknown) => void,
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
          onFailure(error);
          throw error;
        }
      },
    },
    { highWaterMark: 0 },
  );
}

async function writeGuarded(
  reader: ByteReader,
  contentLength: number,
  write: (body: ByteStream) => Promise<void>,
): Promise<void> {
  let sourceFailure: { error: unknown } | undefined;
  const body = guardedBody(exactChunks(reader, contentLength), (error) => {
    sourceFailure ??= { error };
  });
  try {
    await write(body);
  } catch (providerError) {
    // WHY: a cancelled read ends like a short source, so the error is chosen
    // before the source is cancelled.
    const error = sourceFailure ? sourceFailure.error : providerError;
    cancelSource(reader, error);
    throw error;
  }
}

export async function writeExactLength(
  source: ByteStream,
  contentLength: number,
  write: (body: ByteStream) => Promise<void>,
): Promise<void> {
  await cancelSourceOnFailure(source, async () => {
    assertValidLength(contentLength);
    await writeGuarded(source.getReader(), contentLength, write);
  });
}
