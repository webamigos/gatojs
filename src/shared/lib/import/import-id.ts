import { createHash } from "node:crypto";

const URL_NAMESPACE = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex");
const UUID_LENGTH = 32;

export interface ImportIdParts {
  source: string;
  type: string;
  id: string;
  organizationId?: string;
}

function withVersion5(bytes: Buffer): Buffer {
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes;
}

export function importId({
  source,
  type,
  id,
  organizationId,
}: ImportIdParts): string {
  const name = JSON.stringify([source, organizationId ?? null, type, id]);
  const digest = createHash("sha1").update(URL_NAMESPACE).update(name).digest();
  return withVersion5(digest)
    .toString("hex")
    .slice(0, UUID_LENGTH)
    .replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}
