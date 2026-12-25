import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/env";
import { currentUnixSecond } from "./link-options";

const KEY_PURPOSE = "gato:storage-link:v1";

type ReadGrant = { direction: "read"; key: string; expiresAt: number };
type WriteGrant = {
  direction: "write";
  key: string;
  expiresAt: number;
  contentType: string;
  maxBytes: number;
};
export type LinkGrant = ReadGrant | WriteGrant;

function signatureOf(payload: string): string {
  const linkKey = createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(KEY_PURPOSE)
    .digest();
  return createHmac("sha256", linkKey).update(payload).digest("base64url");
}

function isSignatureValid(payload: string, signature: string): boolean {
  const given = Buffer.from(signature);
  const expected = Buffer.from(signatureOf(payload));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function createLinkToken(grant: LinkGrant): string {
  const payload = Buffer.from(JSON.stringify(grant)).toString("base64url");
  return `${payload}.${signatureOf(payload)}`;
}

export function readLinkToken<Direction extends LinkGrant["direction"]>(
  token: string,
  direction: Direction,
): Extract<LinkGrant, { direction: Direction }> | null {
  // WHY: everything before the last dot is signed, so text added to a valid
  // token changes what the signature has to match.
  const signatureStart = token.lastIndexOf(".") + 1;
  const payload = token.slice(0, signatureStart - 1);
  if (!isSignatureValid(payload, token.slice(signatureStart))) {
    return null;
  }
  const grant = JSON.parse(
    Buffer.from(payload, "base64url").toString(),
  ) as LinkGrant;
  if (grant.direction !== direction || currentUnixSecond() >= grant.expiresAt) {
    return null;
  }
  return grant as Extract<LinkGrant, { direction: Direction }>;
}
