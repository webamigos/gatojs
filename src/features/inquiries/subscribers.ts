import { trackAudit } from "@/shared/lib/audit";
import {
  defineSubscribers,
  type EventOf,
} from "@/shared/lib/events/define-events";

type SavedEvent =
  | EventOf<"inquiries.form-changed">
  | EventOf<"inquiries.assigned">
  | EventOf<"inquiries.note-saved">
  | EventOf<"inquiries.contact-linked">
  | EventOf<"inquiries.settings-changed">;

interface Saved {
  entityType: "inquiries.form" | "inquiries.inquiry" | "inquiries.settings";
  entityId: string;
  newData?: unknown;
}

function auditSaved(
  {
    name,
    organizationId,
    actorUserId,
    serviceMode,
    impersonatedBy,
  }: SavedEvent,
  saved: Saved,
): Promise<void> {
  return trackAudit({
    organizationId,
    actorUserId,
    serviceMode,
    impersonatedBy,
    action: name,
    ...saved,
  });
}

export const subscribers = defineSubscribers({
  "inquiries.form-changed": {
    id: "inquiries.audit-form-changed",
    run: (event) =>
      auditSaved(event, {
        entityType: "inquiries.form",
        entityId: event.payload.formId,
        newData: { change: event.payload.change },
      }),
  },
  "inquiries.assigned": {
    id: "inquiries.audit-assigned",
    run: (event) =>
      auditSaved(event, {
        entityType: "inquiries.inquiry",
        entityId: event.payload.inquiryId,
        newData: { ownerId: event.payload.ownerId },
      }),
  },
  "inquiries.note-saved": {
    id: "inquiries.audit-note-saved",
    run: (event) =>
      auditSaved(event, {
        entityType: "inquiries.inquiry",
        entityId: event.payload.inquiryId,
      }),
  },
  "inquiries.contact-linked": {
    id: "inquiries.audit-contact-linked",
    run: (event) => {
      const { inquiryId, personId, companyId } = event.payload;
      return auditSaved(event, {
        entityType: "inquiries.inquiry",
        entityId: inquiryId,
        newData: { personId, companyId },
      });
    },
  },
  "inquiries.settings-changed": {
    id: "inquiries.audit-settings-changed",
    run: (event) =>
      auditSaved(event, {
        entityType: "inquiries.settings",
        entityId: event.organizationId,
        newData: { keepMonths: event.payload.keepMonths },
      }),
  },
  "contacts.person-erased": {
    id: "inquiries.forget-person",
    run: async ({ organizationId, payload: { personId } }) => {
      const { forgetPerson } = await import("./services/forget-person");
      await forgetPerson({ organizationId, personId });
    },
  },
  // WHY: loaded late, because the mails read the address of the app from @/env, which imports the
  // registry back.
  "inquiries.received": [
    {
      id: "inquiries.mail-confirmation",
      run: async (event) => {
        const { mailConfirmation } = await import("./services/mail-received");
        await mailConfirmation(event);
      },
    },
    {
      id: "inquiries.mail-new-inquiry",
      run: async (event) => {
        const { mailNewInquiry } = await import("./services/mail-received");
        await mailNewInquiry(event);
      },
    },
  ],
});
