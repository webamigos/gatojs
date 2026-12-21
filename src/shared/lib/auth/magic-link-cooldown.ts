import { createHash } from "node:crypto";
import type { InternalAdapter } from "better-auth";

export const MAGIC_LINK_COOLDOWN_SECONDS = 60;

const COOLDOWN_PREFIX = "throttle:magic-link:";
const COOLDOWN_MARKER = "1";

export type MagicLinkCooldownAdapter = Pick<
  InternalAdapter,
  "findVerificationValue" | "reserveVerificationValue"
>;

export function magicLinkCooldownIdentifier(email: string): string {
  const digest = createHash("sha256").update(email.toLowerCase()).digest("hex");
  return `${COOLDOWN_PREFIX}${digest}`;
}

export async function claimMagicLinkCooldown(
  adapter: MagicLinkCooldownAdapter,
  email: string,
  now: Date,
): Promise<boolean> {
  const identifier = magicLinkCooldownIdentifier(email);
  // WHY: the reservation key is derived from the identifier, so an expired row blocks it until
  // something deletes it; findVerificationValue deletes an expired row it finds.
  await adapter.findVerificationValue(identifier);
  return adapter.reserveVerificationValue({
    identifier,
    value: COOLDOWN_MARKER,
    expiresAt: new Date(now.getTime() + MAGIC_LINK_COOLDOWN_SECONDS * 1000),
  });
}
