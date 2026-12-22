import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const SECRET_PREFIX = "whsec_";
const SECRET_BYTES = 32;
const DEFAULT_TOLERANCE_SECONDS = 300;

export type WebhookVerifyProblem = "missing-header" | "timestamp" | "signature";

export function createWebhookSecret(
  random: (bytes: number) => Buffer = randomBytes,
): string {
  return `${SECRET_PREFIX}${random(SECRET_BYTES).toString("base64")}`;
}

function signingKey(secret: string): Buffer | null {
  if (!secret.startsWith(SECRET_PREFIX)) {
    return null;
  }

  const encoded = secret.slice(SECRET_PREFIX.length);
  const key = Buffer.from(encoded, "base64");
  // WHY: Buffer.from skips characters outside base64, so a damaged secret would silently become a weaker key.
  const isIntact = key.length > 0 && key.toString("base64") === encoded;

  return isIntact ? key : null;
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

  const isFresh = Math.abs(now() - Number(timestamp)) <= toleranceSeconds;
  if (!isFresh) {
    return { ok: false, problem: "timestamp" };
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
