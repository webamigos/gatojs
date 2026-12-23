import { idSchema } from "@/shared/lib/ids";

export interface InvitationReference {
  id: string;
  proof: string | null;
}

const LINK_VALUE = /^([0-9a-f-]{36})(?:_([A-Za-z0-9_-]{43}))?$/i;

export function readInvitationLinkValue(
  value: unknown,
): InvitationReference | null {
  if (typeof value !== "string") {
    return null;
  }
  const match = LINK_VALUE.exec(value);
  if (match === null) {
    return null;
  }
  const id = idSchema.safeParse(match[1]);
  return id.success ? { id: id.data, proof: match[2] ?? null } : null;
}

export function invitationLinkValueOf({
  id,
  proof,
}: InvitationReference): string {
  return proof === null ? id : `${id}_${proof}`;
}
