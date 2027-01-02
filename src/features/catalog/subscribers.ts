import { trackAudit, type OrganizationAuditEvent } from "@/shared/lib/audit";
import { defineSubscribers } from "@/shared/lib/events/define-events";

type Origin = Pick<
  OrganizationAuditEvent,
  "organizationId" | "actorUserId" | "serviceMode" | "impersonatedBy"
>;

function auditEvent(
  { organizationId, actorUserId, serviceMode, impersonatedBy }: Origin,
  entry: Omit<OrganizationAuditEvent, keyof Origin>,
): Promise<void> {
  return trackAudit({
    organizationId,
    actorUserId,
    serviceMode,
    impersonatedBy,
    ...entry,
  });
}

const PRODUCT = "catalog.product";

export const subscribers = defineSubscribers({
  "catalog.dictionary-changed": {
    id: "catalog.audit-dictionary-changed",
    run: (event) =>
      auditEvent(event, {
        action: event.name,
        entityType: `catalog.${event.payload.kind}`,
        entityId: event.payload.id,
        newData: { change: event.payload.change },
      }),
  },
  "catalog.settings-changed": {
    id: "catalog.audit-settings-changed",
    run: (event) =>
      auditEvent(event, {
        action: event.name,
        entityType: "catalog.settings",
        entityId: event.organizationId,
        newData: { changedFields: event.payload.changedFields },
      }),
  },
  "catalog.product-created": {
    id: "catalog.audit-product-created",
    run: (event) =>
      auditEvent(event, {
        action: event.name,
        entityType: PRODUCT,
        entityId: event.payload.productId,
      }),
  },
  "catalog.product-updated": {
    id: "catalog.audit-product-updated",
    run: (event) =>
      auditEvent(event, {
        action: event.name,
        entityType: PRODUCT,
        entityId: event.payload.productId,
        newData: { changedFields: event.payload.changedFields },
      }),
  },
  "catalog.costs-changed": {
    id: "catalog.audit-costs-changed",
    run: (event) =>
      auditEvent(event, {
        action: event.name,
        entityType: PRODUCT,
        entityId: event.payload.productId,
      }),
  },
  "catalog.price-list-saved": {
    id: "catalog.audit-price-list-saved",
    run: (event) =>
      auditEvent(event, {
        action: event.name,
        entityType: "catalog.price-list",
        entityId: event.payload.priceListId,
        newData: {
          change: event.payload.change,
          changedFields: event.payload.changedFields,
        },
      }),
  },
});
