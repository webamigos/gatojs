import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OrganizationJobContext } from "@/shared/lib/jobs";

export type TransitionActor = OrgContext | OrganizationJobContext;

// WHY: a job skips the permission check, so the test looks for a field that only a job has;
// anything else is treated as a person.
export function isJob(actor: TransitionActor): actor is OrganizationJobContext {
  return Object.hasOwn(actor, "jobId");
}
