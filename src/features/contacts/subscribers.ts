import { trackAudit } from "@/shared/lib/audit";
import { defineSubscribers } from "@/shared/lib/events/define-events";

const ENTITY_TYPE = "contacts.company";

export const subscribers = defineSubscribers({
  "contacts.company-created": {
    id: "contacts.audit-company-created",
    run: ({
      organizationId,
      actorUserId,
      serviceMode,
      impersonatedBy,
      ...event
    }) =>
      trackAudit({
        organizationId,
        actorUserId,
        serviceMode,
        impersonatedBy,
        action: event.name,
        entityType: ENTITY_TYPE,
        entityId: event.payload.companyId,
      }),
  },
  "contacts.company-updated": {
    id: "contacts.audit-company-updated",
    run: ({
      organizationId,
      actorUserId,
      serviceMode,
      impersonatedBy,
      ...event
    }) =>
      trackAudit({
        organizationId,
        actorUserId,
        serviceMode,
        impersonatedBy,
        action: event.name,
        entityType: ENTITY_TYPE,
        entityId: event.payload.companyId,
        newData: { changedFields: event.payload.changedFields },
      }),
  },
});
