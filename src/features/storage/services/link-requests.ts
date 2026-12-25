import type { ObjectStorage } from "../contracts/storage.types";
import { streamToCaller } from "./answer-stream";
import { readLinkToken } from "./link-token";
import { isLocalStorage } from "./local-storage";
import { getStorageProvider } from "./storage";
import { StorageLengthError, StorageObjectExistsError } from "./storage-errors";

const WHOLE_NUMBER = /^\d+$/;

function emptyAnswer(status: number): Response {
  return new Response(null, { status });
}

function linkedStorage(): ObjectStorage | null {
  const storage = getStorageProvider();
  return isLocalStorage(storage) ? storage : null;
}

function refusedLength(
  declared: string | null,
  maxBytes: number,
): Response | null {
  if (declared === null) {
    return emptyAnswer(411);
  }
  if (!WHOLE_NUMBER.test(declared)) {
    return emptyAnswer(400);
  }
  return Number(declared) > maxBytes ? emptyAnswer(413) : null;
}

function refusedWrite(error: unknown): Response {
  if (error instanceof StorageObjectExistsError) {
    return emptyAnswer(409);
  }
  if (error instanceof StorageLengthError) {
    return emptyAnswer(400);
  }
  throw error;
}

export async function answerLinkedRead(
  token: string,
  signal: AbortSignal,
): Promise<Response> {
  const storage = linkedStorage();
  const grant = readLinkToken(token, "read");
  const stored = grant && (await storage?.getStream(grant.key));
  if (!stored) {
    return emptyAnswer(404);
  }
  return new Response(await streamToCaller(stored, signal), {
    headers: {
      "Content-Length": String(stored.contentLength),
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function answerLinkedWrite(
  token: string,
  request: Request,
): Promise<Response> {
  const storage = linkedStorage();
  const grant = readLinkToken(token, "write");
  if (!storage || !grant) {
    return emptyAnswer(404);
  }
  if (request.headers.get("content-type") !== grant.contentType) {
    return emptyAnswer(403);
  }
  const declared = request.headers.get("content-length");
  const refusal = refusedLength(declared, grant.maxBytes);
  if (refusal) {
    return refusal;
  }
  try {
    await storage.putStream(grant.key, request.body ?? new Blob().stream(), {
      contentType: grant.contentType,
      contentLength: Number(declared),
      signal: request.signal,
      ifAbsent: true,
    });
  } catch (error) {
    return request.signal.aborted ? emptyAnswer(499) : refusedWrite(error);
  }
  return emptyAnswer(200);
}
