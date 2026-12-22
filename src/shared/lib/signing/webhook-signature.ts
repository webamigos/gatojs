import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const SECRET_PREFIX = "whsec_";
const SECRET_BYTES = 32;
const MIN_SECRET_BYTES = 24;
const MAX_SECRET_BYTES = 64;
const DEFAULT_TOLERANCE_SECONDS = 300;
const CONTENT_SEPARATOR = ".";
const ONLY_DIGITS = /^\d+$/;

export type WebhookVerifyProblem = "missing-header" | "timestamp" | "signature";

function encodeSecret(key: Buffer): string {
  return `${SECRET_PREFIX}${key.toString("base64")}`;
}

export function createWebhookSecret(
  random: (bytes: number) => Buffer = randomBytes,
): string {
  return encodeSecret(random(SECRET_BYTES));
}

function signingKey(secret: string): Buffer | null {
  const key = Buffer.from(secret.slice(SECRET_PREFIX.length), "base64");
  // WHY: Buffer.from skips characters outside base64, so a damaged secret would silently become a weaker key.
  const isIntact = encodeSecret(key) === secret;
  const hasAllowedSize =
    key.length >= MIN_SECRET_BYTES && key.length <= MAX_SECRET_BYTES;

  return isIntact && hasAllowedSize ? key : null;
}

function signatureFor(key: Buffer, content: string): string {
  return `v1,${createHmac("sha256", key).update(content).digest("base64")}`;
}

function isSameSignature(candidate: string, expected: string): boolean {
  const candidateBytes = Buffer.from(candidate);
  const expectedBytes = Buffer.from(expected);

  return (
    candidateBytes.length === expectedBytes.length &&
    timingSafeEqual(candidateBytes, expectedBytes)
  );
}

export function signWebhook(input: {
  secrets: readonly string[];
  id: string;
  timestamp: number;
  body: string;
}): string {
  if (input.secrets.length === 0) {
    throw new Error("Webhook signing needs at least one secret");
  }

  if (input.id.includes(CONTENT_SEPARATOR)) {
    throw new Error("Webhook id must not contain a dot");
  }

  const content = `${input.id}.${input.timestamp}.${input.body}`;

  return input.secrets
    .map((secret) => {
      const key = signingKey(secret);
      if (!key) {
        throw new Error("Webhook secret must be whsec_ followed by base64");
      }

      return signatureFor(key, content);
    })
    .join(" ");
}

export function verifyWebhook(input: {
  secrets: readonly string[];
  headers: Record<string, string | undefined>;
  body: string;
  toleranceSeconds?: number;
  now?: () => number;
}): { ok: true } | { ok: false; problem: WebhookVerifyProblem } {
  const {
    toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
    now = () => Math.floor(Date.now() / 1000),
  } = input;
  const id = input.headers["webhook-id"];
  const timestamp = input.headers["webhook-timestamp"];
  const signatures = input.headers["webhook-signature"];

  if (!id || !timestamp || !signatures) {
    return { ok: false, problem: "missing-header" };
  }

  const isFresh =
    ONLY_DIGITS.test(timestamp) &&
    Math.abs(now() - Number(timestamp)) <= toleranceSeconds;
  if (!isFresh) {
    return { ok: false, problem: "timestamp" };
  }

  // WHY: a dot in the id lets a replay move the old timestamp into the id under the same signature.
  if (id.includes(CONTENT_SEPARATOR)) {
    return { ok: false, problem: "signature" };
  }

  const content = `${id}.${timestamp}.${input.body}`;
  const candidates = signatures.split(" ");
  const isSigned = input.secrets.some((secret) => {
    const key = signingKey(secret);
    if (!key) {
      return false;
    }

    const expected = signatureFor(key, content);
    return candidates.some((candidate) => isSameSignature(candidate, expected));
  });

  return isSigned ? { ok: true } : { ok: false, problem: "signature" };
}
