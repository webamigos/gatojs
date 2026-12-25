import { SafeFetchError } from "@/shared/lib/outbound/safe-fetch-error";

const MAX_LINE_BYTES = 65_536;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = Buffer.from("\r");

export interface StreamLine {
  bytes: Buffer;
  hasEnd: boolean;
}

function isEmpty(line: Buffer): boolean {
  return line.length === 0 || line.equals(CARRIAGE_RETURN);
}

function createLineBuffer() {
  let parts: Buffer[] = [];
  let bytes = 0;

  return {
    add(part: Buffer): void {
      bytes += part.length;
      if (bytes > MAX_LINE_BYTES) {
        throw new SafeFetchError("response-too-large");
      }
      parts.push(part);
    },
    // WHY: a line leaves as bytes, because a chunk can end in the middle of a character.
    take(): Buffer {
      const line = Buffer.concat(parts);
      parts = [];
      bytes = 0;
      return line;
    },
  };
}

async function* splitLines(
  chunks: AsyncIterable<Buffer>,
): AsyncGenerator<StreamLine> {
  const current = createLineBuffer();

  for await (const chunk of chunks) {
    let start = 0;
    let end = chunk.indexOf(LINE_FEED);
    while (end !== -1) {
      current.add(chunk.subarray(start, end));
      yield { bytes: current.take(), hasEnd: true };
      start = end + 1;
      end = chunk.indexOf(LINE_FEED, start);
    }
    current.add(chunk.subarray(start));
  }

  yield { bytes: current.take(), hasEnd: false };
}

export async function* filledLines(
  chunks: AsyncIterable<Buffer>,
): AsyncGenerator<StreamLine> {
  for await (const line of splitLines(chunks)) {
    if (!isEmpty(line.bytes)) {
      yield line;
    }
  }
}
