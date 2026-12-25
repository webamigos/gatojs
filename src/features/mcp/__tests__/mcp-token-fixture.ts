import {
  createHash,
  generateKeyPairSync,
  randomUUID,
  sign,
  type KeyObject,
} from "node:crypto";
import { auth } from "@/shared/lib/auth";
import { RESOURCE } from "./oauth-flow-fixture";

const ISSUER = "http://localhost:3000/api/auth";

type Claims = Record<string, unknown>;

export interface Holder {
  userId: string;
  clientId: string;
  organizationId: string;
}

interface TokenSigner {
  signJWT(input: { body: { payload: Claims } }): Promise<{ token: string }>;
}

export function secondsNow(): number {
  return Math.floor(Date.now() / 1000);
}

function encoded(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function compactJwt(header: Claims, payload: Claims, key: KeyObject): string {
  const content = `${encoded(header)}.${encoded(payload)}`;
  const signature = sign(null, Buffer.from(content), key);
  return `${content}.${signature.toString("base64url")}`;
}

export function claimsFor(holder: Holder, changed: Claims = {}): Claims {
  const now = secondsNow();
  const claims: Claims = {
    iss: ISSUER,
    aud: RESOURCE,
    sub: holder.userId,
    azp: holder.clientId,
    org_id: holder.organizationId,
    scope: "mcp:read offline_access",
    iat: now,
    exp: now + 900,
    ...changed,
  };
  return Object.fromEntries(
    Object.entries(claims).filter(([, value]) => value !== undefined),
  );
}

export async function tokenFor(
  holder: Holder,
  changed: Claims = {},
): Promise<string> {
  const { signJWT } = auth.api as unknown as TokenSigner;
  const { token } = await signJWT({
    body: { payload: claimsFor(holder, changed) },
  });
  return token;
}

export function headerOf(token: string): Claims {
  return JSON.parse(
    Buffer.from(token.split(".")[0] ?? "", "base64url").toString("utf8"),
  ) as Claims;
}

export function tokenOfAnotherKey(holder: Holder, kid: unknown): string {
  const { privateKey } = generateKeyPairSync("ed25519");
  return compactJwt({ alg: "EdDSA", kid }, claimsFor(holder), privateKey);
}

export interface StoredKey {
  token(holder: Holder, header: Claims): string;
}

// WHY: the key is older than the one of the app, so the app signs and verifies as before.
export async function storeSecondSigningKey(): Promise<StoredKey> {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const { adapter } = await auth.$context;
  await adapter.create({
    model: "jwks",
    data: {
      publicKey: JSON.stringify(publicKey.export({ format: "jwk" })),
      privateKey: "unused",
      alg: "EdDSA",
      crv: "Ed25519",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  });
  return {
    token: (holder, header) =>
      compactJwt({ alg: "EdDSA", ...header }, claimsFor(holder), privateKey),
  };
}

export function unsignedToken(holder: Holder, kid: unknown): string {
  return `${encoded({ alg: "none", kid })}.${encoded(claimsFor(holder))}.`;
}

export interface ProofKey {
  thumbprint: string;
  proof(token: string, changed?: Claims): string;
}

export function createProofKey(): ProofKey {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const { x } = publicKey.export({ format: "jwk" });
  const jwk = { crv: "Ed25519", kty: "OKP", x };
  return {
    thumbprint: createHash("sha256")
      .update(JSON.stringify(jwk))
      .digest("base64url"),
    proof(token, changed = {}) {
      const payload = {
        htm: "POST",
        htu: RESOURCE,
        jti: randomUUID(),
        iat: secondsNow(),
        ath: createHash("sha256").update(token).digest("base64url"),
        ...changed,
      };
      return compactJwt(
        { alg: "EdDSA", typ: "dpop+jwt", jwk },
        Object.fromEntries(
          Object.entries(payload).filter(([, value]) => value !== undefined),
        ),
        privateKey,
      );
    },
  };
}
