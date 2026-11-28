import { createHash } from "node:crypto";

const KEY_HASH_LENGTH = 40;

export function jobKeyHash(
  job: string,
  organizationId: string | null,
  key: string,
): string {
  const digest = createHash("sha256")
    .update(JSON.stringify([job, organizationId, key]), "utf8")
    .digest("hex");
  return `${job}-${digest.slice(0, KEY_HASH_LENGTH)}`;
}
