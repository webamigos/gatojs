export const MAX_BODY_BYTES = 1_048_576;

type Refusal = "too-large" | "timeout";

export interface BodyLimits {
  maxBytes: number;
  deadlineMs: number | null;
  late?: Refusal;
}

export const BODY_OF_A_CALL: BodyLimits = {
  maxBytes: MAX_BODY_BYTES,
  deadlineMs: 15_000,
};

// WHY: a caller over its limit is refused anyway, and its body only names the tool for the row.
export const BODY_OF_A_LIMITED_CALL: BodyLimits = {
  maxBytes: 65_536,
  deadlineMs: 1000,
  late: "too-large",
};

export type CallBody =
  | { kind: "call"; call: object }
  | { kind: "too-large" }
  | { kind: "timeout" }
  | { kind: "invalid" };

type SentText = { text: string } | { refusal: Refusal };

type BodyReader = ReadableStreamDefaultReader<Uint8Array>;

async function readUpTo(
  reader: BodyReader,
  maxBytes: number,
): Promise<SentText> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value } = await reader.read();
    if (value === undefined) {
      return { text: Buffer.concat(chunks).toString("utf8") };
    }
    size += value.byteLength;
    if (size > maxBytes) {
      return { refusal: "too-large" };
    }
    chunks.push(value);
  }
}

function release(reader: BodyReader): void {
  // WHY: the cancel waits for a chunk that a silent caller never sends, so nothing waits for it.
  reader.cancel().catch(() => undefined);
  reader.releaseLock();
}

async function readText(
  { headers, body }: Request,
  { maxBytes, deadlineMs, late = "timeout" }: BodyLimits,
): Promise<SentText> {
  if (Number(headers.get("content-length")) > maxBytes) {
    return { refusal: "too-large" };
  }
  if (body === null) {
    return { text: "" };
  }
  const reader = body.getReader();
  const reading = readUpTo(reader, maxBytes);
  const deadline = Promise.withResolvers<SentText>();
  const timer =
    deadlineMs === null
      ? undefined
      : setTimeout(() => deadline.resolve({ refusal: late }), deadlineMs);
  try {
    return await Promise.race([reading, deadline.promise]);
  } finally {
    clearTimeout(timer);
    release(reader);
  }
}

// WHY: a list of calls would count as one call for the limit, so only one object is accepted.
function isOneCall(sent: unknown): sent is object {
  return typeof sent === "object" && sent !== null && !Array.isArray(sent);
}

export async function readCallBody(
  request: Request,
  limits: BodyLimits,
): Promise<CallBody> {
  try {
    const read = await readText(request, limits);
    if ("refusal" in read) {
      return { kind: read.refusal };
    }
    const sent: unknown = JSON.parse(read.text);
    return isOneCall(sent) ? { kind: "call", call: sent } : { kind: "invalid" };
  } catch {
    return { kind: "invalid" };
  }
}
