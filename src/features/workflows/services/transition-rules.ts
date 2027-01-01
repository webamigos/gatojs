import { can } from "@/shared/lib/auth/permissions";
import type { WorkflowTransition } from "../define-workflow";
import { isExternal, isPerson, personId, type TransitionActor } from "./actor";

export function actorRefusal(
  {
    permission,
    blockedWhenImpersonating,
    approvals,
    external,
  }: Pick<
    WorkflowTransition,
    "permission" | "blockedWhenImpersonating" | "approvals" | "external"
  >,
  actor: TransitionActor,
): string | null {
  if (isExternal(actor) !== (external === true)) {
    return "workflows.transition-not-allowed";
  }
  if (!isPerson(actor)) {
    return null;
  }
  if (permission !== null && !can(actor, permission)) {
    return "core.denied";
  }
  // WHY: otherwise one support person could fill the places of several people.
  const isBlocked = blockedWhenImpersonating || approvals !== undefined;
  return isBlocked && actor.impersonatedBy !== null
    ? "core.impersonation-blocked"
    : null;
}

export function startsFrom(
  { from }: Pick<WorkflowTransition, "from">,
  status: unknown,
): boolean {
  return from.some((name) => name === status);
}

export function recordRefusal(
  { refuse }: Pick<WorkflowTransition, "refuse">,
  record: Parameters<NonNullable<WorkflowTransition["refuse"]>>[0],
  actor: TransitionActor,
): string | null {
  const code = refuse?.(record, { userId: personId(actor) });
  return typeof code === "string" ? code : null;
}
