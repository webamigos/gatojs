import { APIError } from "better-auth/api";
import { mayConnect } from "./connect-eligibility";

export async function organizationClaims({
  user,
  referenceId,
}: {
  user?: { id: string } | null;
  referenceId?: string;
}): Promise<{ org_id: string }> {
  if (!user || !referenceId || !(await mayConnect(user.id, referenceId))) {
    throw new APIError("BAD_REQUEST", {
      error: "invalid_grant",
      error_description: "the user can no longer connect in this organization",
    });
  }
  return { org_id: referenceId };
}
