import { createHash, randomBytes } from "node:crypto";

export interface TokenClaim {
  organizationId: string;
  tokenHash: string;
}

const SECRET_BYTES = 32;
const ORGANIZATION_LENGTH = 22;
const TOKEN = /^[A-Za-z0-9_-]{65}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function encodeOrganization(organizationId: string): string {
  return Buffer.from(organizationId.replaceAll("-", ""), "hex").toString(
    "base64url",
  );
}

function decodeOrganization(encoded: string): string {
  return Buffer.from(encoded, "base64url")
    .toString("hex")
    .replace(/(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

// WHY: the hash is made of the text and not of its bytes, because two texts can decode to the
// same bytes, and a changed character must never open a link.
function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function createToken(organizationId: string): {
  token: string;
  tokenHash: string;
} {
  if (!UUID.test(organizationId)) {
    throw new Error("A share link needs the id of an organization");
  }
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  return {
    token: `${encodeOrganization(organizationId)}${secret}`,
    tokenHash: hashSecret(secret),
  };
}

export function readToken(text: unknown): TokenClaim | null {
  if (typeof text !== "string" || !TOKEN.test(text)) {
    return null;
  }
  const encoded = text.slice(0, ORGANIZATION_LENGTH);
  const organizationId = decodeOrganization(encoded);
  if (encodeOrganization(organizationId) !== encoded) {
    return null;
  }
  return {
    organizationId,
    tokenHash: hashSecret(text.slice(ORGANIZATION_LENGTH)),
  };
}
