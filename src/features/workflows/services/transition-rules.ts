import { can } from "@/shared/lib/auth/permissions";
import type { WorkflowTransition } from "../define-workflow";
import { isJob, type TransitionActor } from "./actor";

export function actorRefusal(
  {
    permission,
    blockedWhenImpersonating,
  }: Pick<WorkflowTransition, "permission" | "blockedWhenImpersonating">,
  actor: TransitionActor,
): string | null {
  if (isJob(actor)) {
    return null;
  }
  if (permission !== null && !can(actor, permission)) {
    return "core.denied";
  }
  return blockedWhenImpersonating && actor.impersonatedBy !== null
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
  const code = refuse?.(record, { userId: isJob(actor) ? null : actor.userId });
  return typeof code === "string" ? code : null;
}
