import { trackAudit } from "@/shared/lib/audit";
import { defineSubscribers } from "@/shared/lib/events/define-events";
import { forgetPerson } from "./services/forget-person";

export const subscribers = defineSubscribers({
  "quotes.created": {
    id: "quotes.audit-created",
    run: ({
      name,
      organizationId,
      actorUserId,
      serviceMode,
      impersonatedBy,
      payload: { quoteId, number },
    }) =>
      trackAudit({
        organizationId,
        actorUserId,
        serviceMode,
        impersonatedBy,
        action: name,
        entityType: "quotes.quote",
        entityId: quoteId,
        newData: { number },
      }),
  },
  "contacts.person-erased": {
    id: "quotes.forget-person",
    run: ({ organizationId, payload: { personId } }) =>
      forgetPerson({ organizationId, personId }),
  },
});
