import { trackAudit } from "@/shared/lib/audit";
import { defineSubscribers } from "@/shared/lib/events/define-events";

export const subscribers = defineSubscribers({
  "inquiries.form-changed": {
    id: "inquiries.audit-form-changed",
    run: ({
      name,
      organizationId,
      actorUserId,
      serviceMode,
      impersonatedBy,
      payload: { formId, change },
    }) =>
      trackAudit({
        organizationId,
        actorUserId,
        serviceMode,
        impersonatedBy,
        action: name,
        entityType: "inquiries.form",
        entityId: formId,
        newData: { change },
      }),
  },
});
