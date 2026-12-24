import { isId } from "@/shared/lib/ids";
import { USER_ROLES } from "./roles";

export interface SyntheticUserInput {
  coreFields: {
    name: string;
    email: string;
    emailVerified: boolean;
    image: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  additionalFields: Record<string, unknown>;
  id: string;
  twoFactorOn: boolean;
}

export function buildSyntheticUser({
  coreFields,
  additionalFields,
  id,
  twoFactorOn,
}: SyntheticUserInput): Record<string, unknown> {
  return {
    ...coreFields,
    ...additionalFields,
    role: USER_ROLES.USER,
    banned: false,
    banReason: null,
    banExpires: null,
    ...(twoFactorOn ? { twoFactorEnabled: false } : {}),
    // WHY: better-auth may pass an id in its own format, while stored users have a UUID v4.
    id: isId(id) ? id : crypto.randomUUID(),
  };
}
