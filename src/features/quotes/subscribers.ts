import { trackAudit } from "@/shared/lib/audit";
import {
  defineSubscribers,
  type EventOf,
} from "@/shared/lib/events/define-events";

type AnswerEvent = EventOf<"quotes.accepted"> | EventOf<"quotes.rejected">;

// WHY: loaded late, because the mail reads the address of the app from @/env, which imports the
// registry back.
async function tellSalesperson(event: AnswerEvent): Promise<void> {
  const { mailAnswer } = await import("./services/mail-answer");
  await mailAnswer(event);
}

export const subscribers = defineSubscribers({
  "quotes.accepted": { id: "quotes.mail-accepted", run: tellSalesperson },
  "quotes.rejected": { id: "quotes.mail-rejected", run: tellSalesperson },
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
