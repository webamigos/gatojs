import type { SignupMembership } from "@/features/organizations/services/signup-membership";

const memberships = new WeakMap<object, SignupMembership>();

export function rememberSignupMembership(
  context: object,
  membership: SignupMembership,
): void {
  memberships.set(context, membership);
}

export function readSignupMembership(
  context: unknown,
): SignupMembership | null {
  if (typeof context !== "object" || context === null) {
    return null;
  }
  return memberships.get(context) ?? null;
}
