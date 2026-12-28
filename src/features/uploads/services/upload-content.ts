import {
  putObject,
  putObjectStream,
  type StorageScope,
} from "@/features/storage/api";
import { TYPE_CHECK_BYTES } from "./validate-upload";

export interface UploadContent {
  size: number;
  readStart(): Promise<Uint8Array>;
  readAll(): Promise<Uint8Array>;
  confirmSize(): Promise<void>;
  write(scope: StorageScope, key: string, contentType: string): Promise<void>;
}

export interface ReceivedContent extends UploadContent {
  dropRest(): Promise<void>;
}

export class IncompleteBodyError extends Error {
  name = "IncompleteBodyError";

  constructor(options?: ErrorOptions) {
    super("The body does not match its declared length", options);
  }
}

export function contentOfBytes(bytes: Uint8Array): UploadContent {
  return {
    size: bytes.byteLength,
    readStart: async () => bytes.subarray(0, TYPE_CHECK_BYTES),
    readAll: async () => bytes,
    confirmSize: async () => undefined,
    write: (scope, key, contentType) =>
      putObject(scope, key, bytes, contentType),
  };
}

export function contentOfFile(file: File): UploadContent {
  const read = async (part: Blob) => new Uint8Array(await part.arrayBuffer());
  const readAll = () => read(file);
  return {
    size: file.size,
    readStart: () => read(file.slice(0, TYPE_CHECK_BYTES)),
    readAll,
    confirmSize: async () => undefined,
    async write(scope, key, contentType) {
      await putObject(scope, key, await readAll(), contentType);
    },
  };
}

export function contentOfBody(
  body: ReadableStream<Uint8Array>,
  size: number,
  signal: AbortSignal,
): ReceivedContent {
  const reader = body.getReader();
  const alreadyRead: Uint8Array[] = [];
  let received = 0;

  function cancel(): void {
    // WHY: the sender is gone; a body that also fails to cancel changes nothing.
    reader.cancel().catch(() => undefined);
  }

  async function readChunk(): Promise<Uint8Array | undefined> {
    try {
      const { value } = await reader.read();
      received += value?.byteLength ?? 0;
      return value;
    } catch (error) {
      throw new IncompleteBodyError({ cause: error });
    }
  }

  async function* allChunks(): AsyncGenerator<Uint8Array, void> {
    yield* alreadyRead.splice(0);
    let chunk = await readChunk();
    while (chunk) {
      yield chunk;
      chunk = await readChunk();
    }
  }

  async function* exactChunks(): AsyncGenerator<Uint8Array, void> {
    let passed = 0;
    for await (const chunk of allChunks()) {
      passed += chunk.byteLength;
      if (passed > size) {
        throw new IncompleteBodyError();
      }
      yield chunk;
    }
    if (passed < size) {
      throw new IncompleteBodyError();
    }
  }

  signal.addEventListener("abort", cancel);

  return {
    size,
    async dropRest() {
      let mayHaveMore = received > 0;
      while (mayHaveMore && received < size) {
        // WHY: the answer is already decided; a body that breaks has no rest.
        const chunk = await readChunk().catch(() => undefined);
        mayHaveMore = chunk !== undefined;
      }
    },
    async readStart() {
      const start = new Uint8Array(Math.min(size, TYPE_CHECK_BYTES));
      let rest: Uint8Array = new Uint8Array();
      let filled = 0;
      while (filled < start.byteLength) {
        const chunk = await readChunk();
        if (!chunk) {
          throw new IncompleteBodyError();
        }
        const part = chunk.subarray(0, start.byteLength - filled);
        start.set(part, filled);
        filled += part.byteLength;
        rest = chunk.subarray(part.byteLength);
      }
      alreadyRead.push(start, rest);
      return start;
    },
    async readAll() {
      const content = new Uint8Array(size);
      let filled = 0;
      for await (const chunk of exactChunks()) {
        content.set(chunk, filled);
        filled += chunk.byteLength;
      }
      return content;
    },
    async confirmSize() {
      const chunks = exactChunks();
      let step = await chunks.next();
      while (!step.done) {
        step = await chunks.next();
      }
    },
    async write(scope, key, contentType) {
      const chunks = allChunks();
      const stream = new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            const { done, value } = await chunks.next();
            if (done) {
              controller.close();
            } else {
              controller.enqueue(value);
            }
          },
        },
        { highWaterMark: 0 },
      );
      await putObjectStream(scope, key, stream, {
        contentType,
        contentLength: size,
        signal,
      });
    },
  };
}
