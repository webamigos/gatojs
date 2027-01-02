import { trackAudit } from "@/shared/lib/audit";
import { defineSubscribers } from "@/shared/lib/events/define-events";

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
    // WHY: loaded late, because the scope of quotes checks its permission in the registry, which
    // also loads this file.
    run: async ({ organizationId, payload: { personId } }) => {
      const { forgetPerson } = await import("./services/forget-person");
      await forgetPerson({ organizationId, personId });
    },
  },
});
