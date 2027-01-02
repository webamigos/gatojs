import type { Prisma } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { companyScope } from "./company-scope";
import { personScope } from "./person-scope";

// WHY: a follow-up has a company, a person or both, and each of them must be active and visible.
// These three never overlap, so their rows can be joined and their numbers added.
export function visibleFollowUps(
  context: OrgContext,
): Prisma.FollowUpWhereInput[] {
  const { organizationId } = context;
  const active = { organizationId, archivedAt: null };
  return [
    { personId: null, company: companyScope.where(context, active) },
    { companyId: null, person: personScope.where(context, active) },
    {
      company: companyScope.where(context, active),
      person: personScope.where(context, active),
    },
  ];
}
