import type { Readable as NodeReadable } from "node:stream";
import { Readable } from "node:stream";
import type { ReadableStream as NodeWebStream } from "node:stream/web";

export function toWebStream(
  readable: NodeReadable,
): ReadableStream<Uint8Array> {
  // WHY: without a strategy some Node versions count chunks instead of bytes
  // and read a large object into memory ahead of its reader.
  return Readable.toWeb(readable, {
    strategy: { highWaterMark: 0 },
  }) as ReadableStream<Uint8Array>;
}

export function toNodeStream(body: ReadableStream<Uint8Array>): NodeReadable {
  return Readable.fromWeb(body as NodeWebStream<Uint8Array>);
}
