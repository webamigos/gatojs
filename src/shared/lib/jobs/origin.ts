import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import type { JobOrigin } from "./runtime";

function isOrgContext(
  source: OrgContext | AnyDomainEvent,
): source is OrgContext {
  return "userId" in source;
}

export function jobOrigin(source: OrgContext | AnyDomainEvent): JobOrigin {
  return {
    organizationId: source.organizationId,
    actorUserId: isOrgContext(source) ? source.userId : source.actorUserId,
    serviceMode: source.serviceMode,
  };
}

export function systemOrigin(reason: string, actorUserId?: string): JobOrigin {
  return {
    organizationId: null,
    actorUserId: actorUserId ?? null,
    serviceMode: false,
    reason,
  };
}
