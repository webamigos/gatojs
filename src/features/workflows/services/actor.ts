import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type { WorkflowTransaction } from "../define-workflow";

// WHY: a symbol cannot come from JSON, so no request can name itself a person from outside;
// Symbol.for, because the production server bundles this module into several chunks.
const EXTERNAL: unique symbol = Symbol.for("gatojs.workflows.external-actor");

export interface ExternalActor {
  readonly organizationId: string;
  readonly serviceMode: false;
  readonly [EXTERNAL]: true;
}

export type InsideActor = OrgContext | OrganizationJobContext;

export type TransitionActor = InsideActor | ExternalActor;

export function externalActor({
  organizationId,
}: {
  organizationId: string;
}): ExternalActor {
  const actor: ExternalActor = {
    organizationId,
    serviceMode: false,
    [EXTERNAL]: true,
  };
  return Object.freeze(actor);
}

export function isExternal(actor: TransitionActor): actor is ExternalActor {
  return (actor as Partial<ExternalActor>)[EXTERNAL] === true;
}

// WHY: a job skips the permission check, so the test looks for a field that only a job has;
// anything else is treated as a person.
export function isJob(actor: TransitionActor): actor is OrganizationJobContext {
  return Object.hasOwn(actor, "jobId");
}

export function isPerson(actor: TransitionActor): actor is OrgContext {
  return !isJob(actor) && !isExternal(actor);
}

export function personId(actor: TransitionActor): string | null {
  return isPerson(actor) ? actor.userId : null;
}

export async function existingUserId(
  database: Pick<WorkflowTransaction, "user">,
  actor: TransitionActor,
): Promise<string | null> {
  if (!isJob(actor)) {
    return personId(actor);
  }
  if (actor.actorUserId === null) {
    return null;
  }
  const user = await database.user.findUnique({
    where: { id: actor.actorUserId },
    select: { id: true },
  });
  return user?.id ?? null;
}
