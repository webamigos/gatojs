import type { SafeFetchErrorCode } from "@/shared/lib/outbound";

export type AttemptError =
  "http-status" | "redirect" | "secret-unreadable" | SafeFetchErrorCode;

const UNREACHABLE_ADDRESS = "unreachable-address";
const ADDRESS_ERRORS: readonly (string | null)[] = [
  "blocked-address",
  "dns",
] satisfies AttemptError[];

export function isAddressError(code: string | null): boolean {
  return ADDRESS_ERRORS.includes(code);
}

// WHY: separate codes would tell an organization which internal names exist.
export function publicDeliveryError(code: string | null): string | null {
  return isAddressError(code) ? UNREACHABLE_ADDRESS : code;
}
