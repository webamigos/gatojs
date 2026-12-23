import { createHash } from "node:crypto";
import { signWebhook } from "@/shared/lib/signing/webhook-signature";
import { ServiceRequestError } from "./request-target";

const SIGNATURE_VERSION = "gato-service-v1";
const VISIBLE_ASCII_KEY = /^[\x21-\x7e]{1,255}$/;

interface SignedParts {
  method: string;
  context: string;
  idempotencyKey: string | null;
  body: string | undefined;
}

function bodyHash(body: string | undefined): string {
  return createHash("sha256")
    .update(body ?? "")
    .digest("hex");
}

function idempotencyHeader(key: string | null): Record<string, string> {
  if (key === null) {
    return {};
  }

  if (!VISIBLE_ASCII_KEY.test(key)) {
    throw new ServiceRequestError(
      "idempotencyKey must have 1 to 255 visible ASCII characters",
    );
  }

  return { "idempotency-key": key };
}

export function canonicalText(
  input: SignedParts & { pathAndQuery: string },
): string {
  return [
    SIGNATURE_VERSION,
    input.method,
    input.pathAndQuery,
    input.context,
    input.idempotencyKey ?? "",
    bodyHash(input.body),
  ].join("\n");
}

export function signedHeaders(
  input: SignedParts & {
    url: URL;
    secrets: readonly string[];
    id: string;
    timestamp: number;
  },
): Record<string, string> {
  const { url, secrets, id, timestamp, context, idempotencyKey } = input;
  const keyHeader = idempotencyHeader(idempotencyKey);

  const text = canonicalText({
    method: input.method,
    pathAndQuery: `${url.pathname}${url.search}`,
    context,
    idempotencyKey,
    body: input.body,
  });

  return {
    "webhook-id": id,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": signWebhook({ secrets, id, timestamp, body: text }),
    "gato-context": context,
    ...keyHeader,
  };
}
