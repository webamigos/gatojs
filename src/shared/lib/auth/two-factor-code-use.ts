import { createHash } from "node:crypto";
import type { InternalAdapter } from "better-auth";

export const TOTP_CODE_RESERVED_SECONDS = 120;

const CODE_PREFIX = "two-factor-code:";
const USED_MARKER = "1";

export type TotpCodeAdapter = Pick<
  InternalAdapter,
  "findVerificationValue" | "reserveVerificationValue"
>;

export function totpCodeIdentifier(userId: string, code: string): string {
  const digest = createHash("sha256").update(`${userId}:${code}`).digest("hex");
  return `${CODE_PREFIX}${digest}`;
}

export async function reserveTotpCode(
  adapter: TotpCodeAdapter,
  input: { userId: string; code: string; now: Date },
): Promise<boolean> {
  const identifier = totpCodeIdentifier(input.userId, input.code);
  // WHY: the reservation key is derived from the identifier, so an expired row blocks it until
  // something deletes it; findVerificationValue deletes an expired row it finds.
  await adapter.findVerificationValue(identifier);
  return adapter.reserveVerificationValue({
    identifier,
    value: USED_MARKER,
    expiresAt: new Date(
      input.now.getTime() + TOTP_CODE_RESERVED_SECONDS * 1000,
    ),
  });
}
