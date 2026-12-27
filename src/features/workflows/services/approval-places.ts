import type { PermissionKey } from "@/extension-points.generated";
import type { StatusChange } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { can } from "@/shared/lib/auth/permissions";
import { filledPlaces } from "./filled-places";

export type Approval = Pick<StatusChange, "actorUserId" | "approvalFor">;

export function approvalBy(
  person: OrgContext,
  needs: readonly PermissionKey[],
): Approval {
  return {
    actorUserId: person.userId,
    approvalFor: needs.filter((permission) => can(person, permission)),
  };
}

export function placesFilledBy(
  needs: readonly string[],
  approvals: readonly Approval[],
): number {
  return filledPlaces(
    needs,
    approvals.map(({ approvalFor }) => approvalFor),
  );
}

export function approvalRefusal(
  needs: readonly string[],
  given: readonly Approval[],
  next: Approval,
): string | null {
  if (given.some(({ actorUserId }) => actorUserId === next.actorUserId)) {
    return "workflows.already-approved";
  }
  return placesFilledBy(needs, [...given, next]) ===
    placesFilledBy(needs, given)
    ? "workflows.approval-not-needed"
    : null;
}
