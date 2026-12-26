import { keepUntilTestEnds } from "@/test/keep-until-test-ends";

export const bytesOf = (text: string) => new TextEncoder().encode(text);

const LETTER_A = 97;

type Step = Uint8Array | (() => Promise<Uint8Array | null>);

export function trackedBody(steps: Iterable<Step>) {
  const seen = { bytes: 0, cancelled: false };
  const waiting = steps[Symbol.iterator]();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>(
    {
      start(created) {
        controller = created;
      },
      async pull() {
        const { done, value } = waiting.next();
        const chunk = typeof value === "function" ? await value() : value;
        if (done || !chunk) {
          controller.close();
          return;
        }
        seen.bytes += chunk.byteLength;
        controller.enqueue(chunk);
      },
      cancel() {
        seen.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, seen, fail: (error: Error) => controller.error(error) };
}

export function* endlessChunks(size: number): Generator<Uint8Array> {
  for (;;) {
    yield new Uint8Array(size).fill(LETTER_A);
  }
}

export function silence(): Promise<null> {
  return new Promise(() => undefined);
}

export interface RawUpload {
  body: Uint8Array | ReadableStream<Uint8Array>;
  query?: string;
  headers?: Record<string, string | null>;
  signal?: AbortSignal;
}

export function rawRequest({
  body,
  query = "?purpose=scan",
  headers = {},
  signal,
}: RawUpload): Request {
  const sent = new Headers({
    "content-type": "application/octet-stream",
    "x-file-name": "report.pdf",
  });
  if (body instanceof Uint8Array) {
    sent.set("content-length", String(body.byteLength));
  }
  for (const [name, value] of Object.entries(headers)) {
    if (value === null) {
      sent.delete(name);
    } else {
      sent.set(name, value);
    }
  }
  return keepUntilTestEnds(
    new Request(`http://localhost/api/uploads/raw${query}`, {
      method: "POST",
      headers: sent,
      body: body as BodyInit,
      signal,
      duplex: "half",
    } as RequestInit),
  );
}

export function multipartRequest(input: {
  file: Uint8Array;
  fileName: string;
  purpose: string;
}): Request {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(input.file)], input.fileName));
  form.set("purpose", input.purpose);
  return new Request("http://localhost/api/uploads", {
    method: "POST",
    body: form,
    headers: { "content-length": String(input.file.byteLength + 1000) },
  });
}

export const CONFIRMATION_OF_ORG_A =
  '{"serviceModeConfirmed":true,"organizationId":"org-a"}';
export const CONFIRMATION_OF_ORG_B =
  '{"serviceModeConfirmed":true,"organizationId":"org-b"}';

export const PDF = bytesOf("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
export const HTML = bytesOf("<html><script>1</script></html>");
