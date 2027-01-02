import { trackAudit, type OrganizationAuditEvent } from "@/shared/lib/audit";
import { defineSubscribers } from "@/shared/lib/events/define-events";

type Origin = Pick<
  OrganizationAuditEvent,
  "organizationId" | "actorUserId" | "serviceMode" | "impersonatedBy"
>;

interface ChangedRecord {
  action: string;
  record:
    "company" | "person" | "entry" | "follow-up" | "follow-up-reason" | "group";
  id: string;
  newData?: Record<string, unknown>;
}

function auditChange(
  { organizationId, actorUserId, serviceMode, impersonatedBy }: Origin,
  { action, record, id, newData }: ChangedRecord,
): Promise<void> {
  return trackAudit({
    organizationId,
    actorUserId,
    serviceMode,
    impersonatedBy,
    action,
    entityType: `contacts.${record}`,
    entityId: id,
    ...(newData && { newData }),
  });
}

export const subscribers = defineSubscribers({
  "contacts.company-created": {
    id: "contacts.audit-company-created",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "company",
        id: event.payload.companyId,
      }),
  },
  "contacts.company-updated": {
    id: "contacts.audit-company-updated",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "company",
        id: event.payload.companyId,
        newData: { changedFields: event.payload.changedFields },
      }),
  },
  "contacts.person-created": {
    id: "contacts.audit-person-created",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "person",
        id: event.payload.personId,
      }),
  },
  "contacts.person-updated": {
    id: "contacts.audit-person-updated",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "person",
        id: event.payload.personId,
        newData: { changedFields: event.payload.changedFields },
      }),
  },
  "contacts.person-linked": {
    id: "contacts.audit-person-linked",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "company",
        id: event.payload.companyId,
        newData: { personId: event.payload.personId },
      }),
  },
  "contacts.person-unlinked": {
    id: "contacts.audit-person-unlinked",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "company",
        id: event.payload.companyId,
        newData: { personId: event.payload.personId },
      }),
  },
  "contacts.person-erased": {
    id: "contacts.audit-person-erased",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "person",
        id: event.payload.personId,
      }),
  },
  "contacts.entry-added": {
    id: "contacts.audit-entry-added",
    run: (event) => {
      const { entryId, companyId, personId, kind } = event.payload;
      return auditChange(event, {
        action: event.name,
        record: "entry",
        id: entryId,
        newData: { companyId, personId, kind },
      });
    },
  },
  "contacts.entry-updated": {
    id: "contacts.audit-entry-updated",
    run: (event) => {
      const { entryId, companyId, personId, changedFields } = event.payload;
      return auditChange(event, {
        action: event.name,
        record: "entry",
        id: entryId,
        newData: { companyId, personId, changedFields },
      });
    },
  },
  "contacts.entry-deleted": {
    id: "contacts.audit-entry-deleted",
    run: (event) => {
      const { entryId, companyId, personId } = event.payload;
      return auditChange(event, {
        action: event.name,
        record: "entry",
        id: entryId,
        newData: { companyId, personId },
      });
    },
  },
  "contacts.follow-up-added": {
    id: "contacts.audit-follow-up-added",
    run: (event) => {
      const { followUpId, ...newData } = event.payload;
      return auditChange(event, {
        action: event.name,
        record: "follow-up",
        id: followUpId,
        newData,
      });
    },
  },
  "contacts.follow-up-updated": {
    id: "contacts.audit-follow-up-updated",
    run: (event) => {
      const { followUpId, ...newData } = event.payload;
      return auditChange(event, {
        action: event.name,
        record: "follow-up",
        id: followUpId,
        newData,
      });
    },
  },
  "contacts.follow-up-closed": {
    id: "contacts.audit-follow-up-closed",
    run: (event) => {
      const { followUpId, ...newData } = event.payload;
      return auditChange(event, {
        action: event.name,
        record: "follow-up",
        id: followUpId,
        newData,
      });
    },
  },
  "contacts.follow-up-reason-saved": {
    id: "contacts.audit-follow-up-reason-saved",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "follow-up-reason",
        id: event.payload.reasonId,
      }),
  },
  "contacts.follow-up-reason-deleted": {
    id: "contacts.audit-follow-up-reason-deleted",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "follow-up-reason",
        id: event.payload.reasonId,
      }),
  },
  "contacts.group-saved": {
    id: "contacts.audit-group-saved",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "group",
        id: event.payload.groupId,
      }),
  },
  "contacts.group-deleted": {
    id: "contacts.audit-group-deleted",
    run: (event) =>
      auditChange(event, {
        action: event.name,
        record: "group",
        id: event.payload.groupId,
      }),
  },
});
