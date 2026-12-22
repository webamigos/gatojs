import type { SafeFetchErrorCode } from "@/shared/lib/outbound";

export type AttemptError = "http-status" | "redirect" | SafeFetchErrorCode;

const UNREACHABLE_ADDRESS = "unreachable-address";
const ADDRESS_ERRORS: readonly string[] = [
  "blocked-address",
  "dns",
] satisfies AttemptError[];

// WHY: separate codes would tell an organization which internal names exist.
export function publicDeliveryError(code: string): string {
  return ADDRESS_ERRORS.includes(code) ? UNREACHABLE_ADDRESS : code;
}
